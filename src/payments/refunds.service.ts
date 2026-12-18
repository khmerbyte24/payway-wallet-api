import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
  type HttpException,
} from '@nestjs/common';
import { addMoney, isSameAmount } from '../common/money.js';
import { PaywayClient } from '../payway/payway.client.js';
import { PaywayRejectedError } from '../payway/payway.errors.js';
import type { VerifiedTransaction } from '../payway/payway.types.js';
import type { CreateRefundDto } from './dto/refund.dto.js';
import { BAKONG_KHQR } from './payment-options.js';
import type { Payment } from './payment.model.js';
import { findAmountProblem } from './payment-rules.js';
import { PaymentsService } from './payments.service.js';
import type { Refund } from './refund.model.js';
import { RefundsRepository, type StartResult } from './refunds.repository.js';

const MS_PER_HOUR = 3_600_000;
const REFUND_WINDOW_HOURS = 30 * 24;
/** How long PayWay must show no refund before the money goes back to the wallet. */
const GIVE_UP_HOURS = 24;
/** PayWay allows 10 lookups a minute, shared with new refunds. */
const CHECKS_PER_ROUND = 3;

/**
 * Codes that PayWay's docs define as refused before any money moved, and PTL36
 * "Transaction not found or is invalid", which the sandbox returns. Any other
 * error, such as PTL58 "Fail to refund", is treated as an unknown result.
 */
const REFUSED_CODES = new Set([
  'PTL02', 'PTL04', 'PTL05', 'PTL06', 'PTL36', 'PTL37', 'PTL57', 'PTL62', 'PTL63',
  'PTL168', 'PTL169', 'PTL181', 'PTL186', 'PTL187',
]);

/**
 * PayWay has no idempotency key for refunds, so each one is sent exactly once.
 * When the answer is lost, only PayWay's refunded total decides what happened.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly refunds: RefundsRepository,
    private readonly payments: PaymentsService,
    private readonly payway: PaywayClient,
  ) {}

  async list(tranId: string): Promise<Refund[]> {
    await this.payments.get(tranId);
    return this.refunds.findByPayment(tranId);
  }

  async create(
    tranId: string,
    dto: CreateRefundDto,
    requesterUid: string | null,
  ): Promise<Refund> {
    const payment = await this.payments.get(tranId);
    if (payment.payment_option === BAKONG_KHQR) {
      throw new ConflictException(
        'Bakong has no refund API. Send the money back from your banking app; for a top-up, ' +
          'first take it out of the wallet with /spend',
      );
    }
    if (!this.payway.canRefund) {
      throw new ServiceUnavailableException('Refunds are off: PAYWAY_RSA_PUBLIC_KEY is not set');
    }
    const problem = findAmountProblem(dto.amount, payment.currency, payment.payment_option);
    if (problem) throw new BadRequestException(problem);

    const existing = await this.refunds.findByReference(tranId, dto.reference);
    if (existing) return sameRefund(existing, dto);
    assertRefundable(payment);

    const current = await this.lookUp(payment);
    const started = await this.refunds.start({
      tran_id: tranId,
      reference: dto.reference,
      amount: dto.amount,
      refunded_before: current.refundedAmount,
      reason: dto.reason ?? null,
      requester_uid: requesterUid,
    });
    if (!('refund' in started)) throw describeRefusal(started.outcome);
    if (started.outcome === 'exists') return sameRefund(started.refund, dto);

    await this.send(started.refund);
    return (await this.refunds.findByReference(tranId, dto.reference))!;
  }

  /** Called by the background job. Never sends a refund, only looks up results. */
  async settleDue(): Promise<void> {
    for (const refund of await this.refunds.claimDue(CHECKS_PER_ROUND)) {
      try {
        await this.settle(refund);
      } catch (error) {
        // Still PROCESSING: a later round tries again.
        this.logger.warn(`Could not check refund ${refund.uid}: ${String(error)}`);
      }
    }
  }

  private async send(refund: Refund): Promise<void> {
    const { uid, tran_id, amount, refunded_before } = refund;
    let total: number | null;
    try {
      total = await this.payway.refund(tran_id, amount);
    } catch (error) {
      if (error instanceof PaywayRejectedError && REFUSED_CODES.has(error.paywayCode)) {
        this.logger.warn(`Refund ${uid} of ${tran_id} was refused: ${error.message}`);
        await this.refunds.fail(refund, {
          code: error.paywayCode,
          message: error.paywayMessage,
        });
        return;
      }
      this.logger.error(
        `Refund ${uid} of ${tran_id} has an unknown result: ${String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return;
    }
    await this.refunds.succeed(refund, total ?? addMoney(refunded_before, amount));
    this.logger.log(`Refunded ${amount} of ${tran_id} (refund ${uid})`);
  }

  private async settle(refund: Refund): Promise<void> {
    const { uid, tran_id, amount, refunded_before } = refund;
    const { refundedAmount } = await this.lookUp(await this.payments.get(tran_id));

    if (isSameAmount(refundedAmount, addMoney(refunded_before, amount))) {
      await this.refunds.succeed(refund, refundedAmount);
      this.logger.log(`Refund ${uid} of ${tran_id} did go through`);
    } else if (!isSameAmount(refundedAmount, refunded_before)) {
      this.logger.error(
        `Refund ${uid} of ${tran_id} needs review: PayWay refunded ${refundedAmount} in total, ` +
          `expected ${refunded_before} or ${addMoney(refunded_before, amount)}`,
      );
    } else if (hoursSince(refund.created_at) >= GIVE_UP_HOURS) {
      await this.refunds.fail(refund, {
        code: 'NOT_REFUNDED',
        message: `PayWay showed no refund after ${GIVE_UP_HOURS} hours`,
      });
      this.logger.warn(`Refund ${uid} of ${tran_id} never happened; the money was released`);
    }
  }

  private async lookUp(payment: Payment): Promise<VerifiedTransaction> {
    const current = await this.payway.getTransactionDetails(payment.tran_id);
    if (!isSameAmount(current.originalAmount, payment.amount)) {
      throw new BadGatewayException('PayWay returned a different amount for this payment');
    }
    return current;
  }
}

function assertRefundable(payment: Payment): void {
  if (payment.status !== 'APPROVED' && payment.status !== 'REFUNDED') {
    throw new ConflictException(`Payment ${payment.tran_id} is ${payment.status}, not paid`);
  }
  if (hoursSince(payment.created_at) >= REFUND_WINDOW_HOURS) {
    throw new ConflictException('PayWay only refunds payments up to 30 days old');
  }
}

function sameRefund(refund: Refund, dto: CreateRefundDto): Refund {
  if (!isSameAmount(refund.amount, dto.amount)) {
    throw new ConflictException('This reference was already used with another amount');
  }
  return refund;
}

type Refusal = Exclude<StartResult, { refund: Refund }>['outcome'];

function describeRefusal(outcome: Refusal): HttpException {
  switch (outcome) {
    case 'busy':
      return new ConflictException('Another refund of this payment is still processing');
    case 'outdated':
      return new ConflictException('This payment was just refunded, please try again');
    case 'too-much':
      return new ConflictException('This is more than what is left to refund');
    case 'not-credited':
      return new ConflictException('This top-up was never credited to the wallet');
    case 'insufficient-balance':
      return new UnprocessableEntityException('The customer already spent this money');
  }
}

function hoursSince(date: Date): number {
  return (Date.now() - date.getTime()) / MS_PER_HOUR;
}
