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
import type { Payment } from './payment.entity.js';
import { findAmountProblem } from './payment-rules.js';
import { PaymentsService } from './payments.service.js';
import type { Refund } from './refund.entity.js';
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
    requestedBy: string | null,
  ): Promise<Refund> {
    if (!this.payway.canRefund) {
      throw new ServiceUnavailableException('Refunds are off: PAYWAY_RSA_PUBLIC_KEY is not set');
    }
    const payment = await this.payments.get(tranId);
    const problem = findAmountProblem(dto.amount, payment.currency, payment.paymentOption);
    if (problem) throw new BadRequestException(problem);

    const existing = await this.refunds.findByReference(tranId, dto.reference);
    if (existing) return sameRefund(existing, dto);
    assertRefundable(payment);

    const current = await this.lookUp(payment);
    const started = await this.refunds.start({
      tranId,
      reference: dto.reference,
      amount: dto.amount,
      refundedBefore: current.refundedAmount,
      reason: dto.reason ?? null,
      requestedBy,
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
        this.logger.warn(`Could not check refund ${refund.id}: ${String(error)}`);
      }
    }
  }

  private async send(refund: Refund): Promise<void> {
    const { id, tranId, amount, refundedBefore } = refund;
    let total: number | null;
    try {
      total = await this.payway.refund(tranId, amount);
    } catch (error) {
      if (error instanceof PaywayRejectedError && REFUSED_CODES.has(error.paywayCode)) {
        this.logger.warn(`Refund ${id} of ${tranId} was refused: ${error.message}`);
        await this.refunds.fail(refund, {
          code: error.paywayCode,
          message: error.paywayMessage,
        });
        return;
      }
      this.logger.error(`Refund ${id} of ${tranId} has an unknown result: ${String(error)}`);
      return;
    }
    await this.refunds.succeed(refund, total ?? addMoney(refundedBefore, amount));
    this.logger.log(`Refunded ${amount} of ${tranId} (refund ${id})`);
  }

  private async settle(refund: Refund): Promise<void> {
    const { id, tranId, amount, refundedBefore } = refund;
    const { refundedAmount } = await this.lookUp(await this.payments.get(tranId));

    if (isSameAmount(refundedAmount, addMoney(refundedBefore, amount))) {
      await this.refunds.succeed(refund, refundedAmount);
      this.logger.log(`Refund ${id} of ${tranId} did go through`);
    } else if (!isSameAmount(refundedAmount, refundedBefore)) {
      this.logger.error(
        `Refund ${id} of ${tranId} needs review: PayWay refunded ${refundedAmount} in total, ` +
          `expected ${refundedBefore} or ${addMoney(refundedBefore, amount)}`,
      );
    } else if (hoursSince(refund.createdAt) >= GIVE_UP_HOURS) {
      await this.refunds.fail(refund, {
        code: 'NOT_REFUNDED',
        message: `PayWay showed no refund after ${GIVE_UP_HOURS} hours`,
      });
      this.logger.warn(`Refund ${id} of ${tranId} never happened; the money was released`);
    }
  }

  private async lookUp(payment: Payment): Promise<VerifiedTransaction> {
    const current = await this.payway.getTransactionDetails(payment.tranId);
    if (!isSameAmount(current.originalAmount, payment.amount)) {
      throw new BadGatewayException('PayWay returned a different amount for this payment');
    }
    return current;
  }
}

function assertRefundable(payment: Payment): void {
  if (payment.status !== 'APPROVED' && payment.status !== 'REFUNDED') {
    throw new ConflictException(`Payment ${payment.tranId} is ${payment.status}, not paid`);
  }
  if (hoursSince(payment.createdAt) >= REFUND_WINDOW_HOURS) {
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
