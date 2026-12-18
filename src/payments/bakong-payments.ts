import { BadGatewayException, Injectable, Logger } from '@nestjs/common';
import { BakongClient } from '../bakong/bakong.client.js';
import type { BakongQr } from '../bakong/bakong.types.js';
import { isSameAmount } from '../common/money.js';
import { Env } from '../config/env.js';
import type { VerifiedTransaction } from '../payway/payway.types.js';
import type { Payment } from './payment.model.js';

export interface BakongVerification {
  transaction: VerifiedTransaction;
  /** Bakong's hash of the transfer that paid the QR. */
  hash: string;
}

/**
 * bakong_khqr payments: a KHQR that pays straight into our Bakong account.
 * Bakong only says whether a QR was paid. It cannot cancel a QR or refund one.
 */
@Injectable()
export class BakongPayments {
  private readonly logger = new Logger(BakongPayments.name);

  constructor(
    private readonly env: Env,
    private readonly bakong: BakongClient,
  ) {}

  get isEnabled(): boolean {
    return this.bakong.isEnabled;
  }

  generateQr(payment: Pick<Payment, 'tran_id' | 'amount' | 'currency' | 'expires_at'>): Promise<BakongQr> {
    return this.bakong.generateQr({
      tranId: payment.tran_id,
      amount: payment.amount,
      currency: payment.currency,
      expiresAt: payment.expires_at,
    });
  }

  /**
   * Returns the confirmed payment, or null while it is unpaid. Approves only a
   * transfer into our own account, for the exact amount and currency.
   */
  async verify(payment: Payment): Promise<BakongVerification | null> {
    const { tran_id: tranId, qr_md5: md5 } = payment;
    // No QR was ever made, so there is nothing that could have been paid.
    if (!md5) return null;

    const result = await this.bakong.checkPayment(md5);
    if (result.status === 'FAILED') {
      this.logger.warn(`A payment of ${tranId} failed at Bakong; the QR can still be paid`);
    }
    if (result.status !== 'PAID') return null;

    if (result.toAccountId !== this.env.BAKONG_ACCOUNT_ID) {
      this.logger.error(
        `Bakong says ${tranId} was paid to ${result.toAccountId}, not ${this.env.BAKONG_ACCOUNT_ID}`,
      );
      throw new BadGatewayException('Bakong reports this payment went to another account');
    }
    if (!isSameAmount(result.amount, payment.amount) || result.currency !== payment.currency) {
      this.logger.error(
        `Amount mismatch on ${tranId}: expected ${payment.amount} ${payment.currency}, ` +
          `Bakong has ${result.amount} ${result.currency}`,
      );
      throw new BadGatewayException('Bakong returned a different amount for this payment');
    }
    return {
      hash: result.hash,
      transaction: {
        status: 'APPROVED',
        originalAmount: payment.amount,
        paidAmount: result.amount,
        paidCurrency: result.currency,
        refundedAmount: 0,
        approvalCode: null,
      },
    };
  }
}
