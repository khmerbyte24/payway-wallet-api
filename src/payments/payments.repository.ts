import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type Repository } from 'typeorm';
import { addMoney } from '../common/money.js';
import type { VerifiedTransaction } from '../payway/payway.types.js';
import { Wallet } from '../wallets/wallet.entity.js';
import { WalletsRepository } from '../wallets/wallets.repository.js';
import { Payment, type PaymentStatus } from './payment.entity.js';

type SettledStatus = Exclude<PaymentStatus, 'PENDING' | 'FAILED' | 'EXPIRED'>;

/**
 * Which stored statuses each new status may replace. The database applies this
 * atomically, so a slow, outdated answer cannot undo a newer one (for example
 * APPROVED overwriting REFUNDED).
 */
const REPLACEABLE: Record<SettledStatus, PaymentStatus[]> = {
  APPROVED: ['PENDING', 'DECLINED', 'CANCELLED', 'FAILED', 'EXPIRED'],
  DECLINED: ['PENDING'],
  CANCELLED: ['PENDING', 'DECLINED'],
  REFUNDED: ['PENDING', 'DECLINED', 'CANCELLED', 'FAILED', 'EXPIRED', 'APPROVED', 'REFUNDED'],
};

export type NewPayment = Pick<
  Payment,
  'tranId' | 'orderId' | 'walletId' | 'amount' | 'currency' | 'paymentOption' | 'expiresAt'
>;

@Injectable()
export class PaymentsRepository {
  constructor(
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly wallets: WalletsRepository,
  ) {}

  async createPending(payment: NewPayment): Promise<void> {
    await this.payments.insert({ ...payment, status: 'PENDING' });
  }

  findByTranId(tranId: string): Promise<Payment | null> {
    return this.payments.findOneBy({ tranId });
  }

  /** Top-ups this user could still pay, over all their wallets. */
  countOpenTopUps(userId: string): Promise<number> {
    return this.payments
      .createQueryBuilder('payment')
      .innerJoin(Wallet, 'wallet', 'wallet.id = payment.walletId')
      .where('wallet.userId = :userId', { userId })
      .andWhere(`payment.status = 'PENDING' AND payment.expiresAt > now()`)
      .getCount();
  }

  async saveQr(tranId: string, qrString: string, deeplink: string | null): Promise<void> {
    await this.payments.update({ tranId }, { qrString, deeplink });
  }

  async markFailed(tranId: string): Promise<void> {
    await this.payments.update({ tranId, status: 'PENDING' }, { status: 'FAILED' });
  }

  /**
   * Picks the payments due for a check and stamps them, so that no other server
   * picks them too.
   * PENDING: due 1 minute after it was created or last checked, and less often
   * as it ages: a tenth of its age, at most 15 minutes. PayWay only answers for
   * 7 days.
   * EXPIRED: every 4 hours for 2 days, in case PayWay settles a payment late.
   */
  async claimDue(limit: number): Promise<string[]> {
    const [rows] = (await this.payments.query(
      `UPDATE payments SET last_checked_at = now()
       WHERE tran_id IN (
         SELECT tran_id FROM payments
         WHERE (
           status = 'PENDING'
           AND created_at > now() - interval '7 days'
           AND COALESCE(last_checked_at, created_at) < now() - LEAST(
             GREATEST((now() - created_at) / 10, interval '1 minute'), interval '15 minutes')
         ) OR (
           status = 'EXPIRED'
           AND expires_at > now() - interval '2 days'
           AND last_checked_at < now() - interval '4 hours'
         )
         ORDER BY status = 'EXPIRED', COALESCE(last_checked_at, created_at)
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING tran_id`,
      [limit],
    )) as [{ tran_id: string }[], number];
    return rows.map((row) => row.tran_id);
  }

  /**
   * Only call this right after PayWay said the payment is still pending. The 10
   * minutes leave time for a payment made at the last moment to show up.
   */
  async markExpired(tranId: string): Promise<boolean> {
    const result = await this.payments
      .createQueryBuilder()
      .update({ status: 'EXPIRED' })
      .where(`tran_id = :tranId AND status = 'PENDING'`, { tranId })
      .andWhere(`expires_at < now() - interval '10 minutes'`)
      .execute();
    return (result.affected ?? 0) > 0;
  }

  /**
   * Stores a result confirmed by PayWay. Returns whether the row changed.
   * A top-up is credited in the same transaction, so a payment is never
   * APPROVED without its credit, and never credited twice.
   */
  async applyVerified(tranId: string, verified: VerifiedTransaction): Promise<boolean> {
    if (verified.status === 'PENDING') return false;
    const { status } = verified;
    return this.payments.manager.transaction(async (manager) => {
      const result = await manager.update(
        Payment,
        { tranId, status: In(REPLACEABLE[status]) },
        {
          status,
          approvalCode: verified.approvalCode,
          paidAmount: verified.paidAmount,
          paidCurrency: verified.paidCurrency,
          // Never goes down: a slow, outdated answer may hold a lower total.
          refundedAmount: () => `GREATEST(refunded_amount, ${Number(verified.refundedAmount)})`,
        },
      );
      if (!result.affected) return false;

      const { walletId, amount } = await manager.findOneByOrFail(Payment, { tranId });
      if (!walletId) return true;
      if (status === 'APPROVED') {
        await this.wallets.creditTopUp(manager, walletId, amount, tranId);
      } else if (status === 'REFUNDED' && verified.refundedAmount > 0) {
        // Refunded before we ever saw it paid: the customer is owed the rest.
        const rest = addMoney(amount, -verified.refundedAmount);
        const isCredited = await this.wallets.hasTopUp(manager, walletId, tranId);
        if (rest > 0 && !isCredited) {
          await this.wallets.creditTopUp(manager, walletId, rest, tranId);
        }
      }
      return true;
    });
  }
}
