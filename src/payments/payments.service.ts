import { randomBytes } from 'node:crypto';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { isSameAmount } from '../common/money.js';
import { PaywayClient } from '../payway/payway.client.js';
import type { GeneratedQr, VerifiedTransaction } from '../payway/payway.types.js';
import { WalletsRepository } from '../wallets/wallets.repository.js';
import type { CreatePaymentDto } from './dto/create-payment.dto.js';
import type { CreateTopUpDto } from './dto/create-top-up.dto.js';
import { BakongPayments } from './bakong-payments.js';
import { BAKONG_KHQR, isPaywayOption } from './payment-options.js';
import type { Payment } from './payment.model.js';
import { findAmountProblem } from './payment-rules.js';
import { PaymentsRepository } from './payments.repository.js';
import { RefundsRepository } from './refunds.repository.js';

const MS_PER_MINUTE = 60_000;
/** Every open payment costs PayWay checks, so one user may not pile them up. */
const MAX_OPEN_TOP_UPS = 5;

export interface CreatedPayment {
  payment: Payment;
  qr: GeneratedQr;
}

interface IssuedQr {
  qr: GeneratedQr;
  /** Only for bakong_khqr. */
  md5: string | null;
}

interface Verification {
  /** null while a bakong_khqr payment is unpaid: Bakong knows nothing else. */
  transaction: VerifiedTransaction | null;
  bakongHash: string | null;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly payments: PaymentsRepository,
    private readonly payway: PaywayClient,
    private readonly wallets: WalletsRepository,
    private readonly refunds: RefundsRepository,
    private readonly bakong: BakongPayments,
  ) {}

  async create(dto: CreatePaymentDto): Promise<CreatedPayment> {
    this.assertCanCreate(dto);
    return this.issueQr(dto, dto.order_id, null);
  }

  /** Creates a QR that credits the user's wallet once PayWay confirms the payment. */
  async createTopUp(userUid: string, dto: CreateTopUpDto): Promise<CreatedPayment> {
    this.assertCanCreate(dto);
    const wallet = await this.wallets.findOrCreate(userUid, dto.currency);
    if (!wallet) throw new NotFoundException(`User ${userUid} was not found`);
    if ((await this.payments.countOpenTopUps(userUid)) >= MAX_OPEN_TOP_UPS) {
      throw new ConflictException('Too many unpaid top-ups. Pay one, or wait for one to expire');
    }
    return this.issueQr(dto, `WALLET-${wallet.uid}`, wallet.uid);
  }

  private async issueQr(
    dto: CreateTopUpDto,
    orderId: string,
    walletUid: string | null,
  ): Promise<CreatedPayment> {
    const pending = {
      tran_id: generateTranId(),
      order_id: orderId,
      wallet_uid: walletUid,
      amount: dto.amount,
      currency: dto.currency,
      payment_option: dto.payment_option,
      expires_at: new Date(Date.now() + dto.lifetime_minutes * MS_PER_MINUTE),
    };
    // Saved before the QR exists so that a callback always finds its payment.
    await this.payments.createPending(pending);

    const { qr, md5 } = await this.generateQr(pending, dto);
    await this.payments.saveQr(pending.tran_id, qr.qrString, qr.deeplink, md5);
    return { payment: await this.get(pending.tran_id), qr };
  }

  async get(tranId: string): Promise<Payment> {
    const payment = await this.payments.findByTranId(tranId);
    if (!payment) throw new NotFoundException(`Payment ${tranId} was not found`);
    return payment;
  }

  /** Gets a top-up of this user. Anything else is "not found", so nothing leaks. */
  async getOwned(tranId: string, userUid: string): Promise<Payment> {
    const payment = await this.get(tranId);
    const isOwner =
      payment.wallet_uid && (await this.wallets.isOwnedBy(payment.wallet_uid, userUid));
    if (!isOwner) throw new NotFoundException(`Payment ${tranId} was not found`);
    return payment;
  }

  /**
   * Asks PayWay, or Bakong for a bakong_khqr payment, for the real status. This
   * is the only way a payment becomes APPROVED.
   */
  async refresh(tranId: string): Promise<Payment> {
    const payment = await this.get(tranId);
    const { transaction: verified, bakongHash } = await this.verify(payment);
    if (!verified) return payment;

    const changed = await this.payments.applyVerified(tranId, verified, bakongHash);
    if (changed) {
      this.logger.log(`Payment ${tranId} is now ${verified.status}`);
      const wasCredited = payment.status === 'APPROVED' || payment.status === 'REFUNDED';
      if (verified.status === 'REFUNDED' && payment.wallet_uid && wasCredited) {
        await this.warnAboutOutsideRefund(payment, verified.refundedAmount);
      }
    }
    return this.get(tranId);
  }

  private async verify(payment: Payment): Promise<Verification> {
    if (!isPaywayOption(payment.payment_option)) {
      const confirmed = await this.bakong.verify(payment);
      return { transaction: confirmed?.transaction ?? null, bakongHash: confirmed?.hash ?? null };
    }
    const verified = await this.payway.checkTransaction(payment.tran_id);
    if (!isSameAmount(verified.originalAmount, payment.amount)) {
      this.logger.error(
        `Amount mismatch on ${payment.tran_id}: expected ${payment.amount}, ` +
          `PayWay has ${verified.originalAmount}`,
      );
      throw new BadGatewayException('PayWay returned a different amount for this payment');
    }
    return { transaction: verified, bakongHash: null };
  }

  /** Refunds made in the PayWay portal do not touch the wallet. */
  private async warnAboutOutsideRefund(payment: Payment, refundedAmount: number): Promise<void> {
    const known = await this.refunds.sumRefunds(payment.tran_id);
    if (refundedAmount <= known) return;
    this.logger.error(
      `Top-up ${payment.tran_id} was refunded outside this API (PayWay ${refundedAmount}, ` +
        `here ${known}); wallet ${payment.wallet_uid} needs review`,
    );
  }

  async close(tranId: string): Promise<Payment> {
    const payment = await this.get(tranId);
    if (payment.status !== 'PENDING') {
      throw new ConflictException(`Payment ${tranId} is ${payment.status} and cannot be closed`);
    }
    if (payment.payment_option === BAKONG_KHQR) {
      throw new ConflictException(
        `A Bakong KHQR cannot be cancelled. It stops working at ${payment.expires_at.toISOString()}`,
      );
    }
    // The customer may have paid, or an earlier close may have gone through
    // without us hearing back. PayWay would refuse to close either one.
    const current = await this.refresh(tranId);
    if (current.status !== 'PENDING') return current;

    await this.payway.closeTransaction(tranId);
    return this.refresh(tranId);
  }

  private async generateQr(
    pending: Pick<Payment, 'tran_id' | 'amount' | 'currency' | 'expires_at'>,
    dto: CreateTopUpDto,
  ): Promise<IssuedQr> {
    const { payment_option: option } = dto;
    try {
      if (!isPaywayOption(option)) {
        const { qrString, qrImage, md5 } = await this.bakong.generateQr(pending);
        const qr = { qrString, qrImage, deeplink: null, appStoreUrl: null, playStoreUrl: null };
        return { qr, md5 };
      }
      const qr = await this.payway.generateQr({
        tranId: pending.tran_id,
        amount: dto.amount,
        currency: dto.currency,
        paymentOption: option,
        lifetimeMinutes: dto.lifetime_minutes,
      });
      return { qr, md5: null };
    } catch (error) {
      await this.payments.markFailed(pending.tran_id);
      throw error;
    }
  }

  private assertCanCreate({ amount, currency, payment_option }: CreateTopUpDto): void {
    const problem = findAmountProblem(amount, currency, payment_option);
    if (problem) throw new BadRequestException(problem);
    if (payment_option === BAKONG_KHQR && !this.bakong.isEnabled) {
      throw new ServiceUnavailableException(
        'Bakong payments are off: BAKONG_ACCOUNT_ID is not set',
      );
    }
  }
}

/** 20 characters, PayWay's maximum: 8 of time (base 36) and 12 random hex. */
function generateTranId(): string {
  return (Date.now().toString(36) + randomBytes(6).toString('hex')).toUpperCase();
}
