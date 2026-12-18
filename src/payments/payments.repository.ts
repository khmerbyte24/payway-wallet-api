import { Injectable } from '@nestjs/common';
import { addMoney } from '../common/money.js';
import { PrismaService } from '../database/prisma.service.js';
import type { VerifiedTransaction } from '../payway/payway.types.js';
import { WalletsRepository } from '../wallets/wallets.repository.js';
import { toPayment, type Payment, type PaymentStatus } from './payment.model.js';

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
  'tran_id' | 'order_id' | 'wallet_uid' | 'amount' | 'currency' | 'payment_option' | 'expires_at'
>;

@Injectable()
export class PaymentsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletsRepository,
  ) {}

  async createPending(payment: NewPayment): Promise<void> {
    await this.prisma.payments.create({ data: { ...payment, status: 'PENDING' } });
  }

  async findByTranId(tran_id: string): Promise<Payment | null> {
    const row = await this.prisma.payments.findUnique({ where: { tran_id } });
    return row && toPayment(row);
  }

  /** Top-ups this user could still pay, over all their wallets. */
  async countOpenTopUps(userUid: string): Promise<number> {
    const [{ count }] = await this.prisma.$queryRaw<[{ count: number }]>`
      SELECT count(*)::int AS count FROM payments p JOIN wallets w ON w.uid = p.wallet_uid
      WHERE w.user_uid = ${userUid}::uuid AND p.status = 'PENDING' AND p.expires_at > now()`;
    return count;
  }

  async saveQr(
    tran_id: string,
    qr_string: string,
    deeplink: string | null,
    qr_md5: string | null = null,
  ): Promise<void> {
    await this.prisma.payments.update({
      where: { tran_id },
      data: { qr_string, deeplink, qr_md5 },
    });
  }

  async markFailed(tran_id: string): Promise<void> {
    await this.prisma.payments.updateMany({
      where: { tran_id, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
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
    const rows = await this.prisma.$queryRaw<{ tran_id: string }[]>`
      UPDATE payments SET last_checked_at = now()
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
         LIMIT ${limit}
         FOR UPDATE SKIP LOCKED
       )
       RETURNING tran_id`;
    return rows.map((row) => row.tran_id);
  }

  /**
   * Only call this right after PayWay said the payment is still pending. The 10
   * minutes leave time for a payment made at the last moment to show up.
   */
  async markExpired(tranId: string): Promise<boolean> {
    const changed = await this.prisma.$executeRaw`
      UPDATE payments SET status = 'EXPIRED', updated_at = now()
      WHERE tran_id = ${tranId} AND status = 'PENDING'
        AND expires_at < now() - interval '10 minutes'`;
    return changed > 0;
  }

  /**
   * Stores a result confirmed by PayWay. Returns whether the row changed.
   * A top-up is credited in the same transaction, so a payment is never
   * APPROVED without its credit, and never credited twice.
   * bakongHash: the Bakong transfer that paid a bakong_khqr payment.
   */
  async applyVerified(
    tranId: string,
    verified: VerifiedTransaction,
    bakongHash: string | null = null,
  ): Promise<boolean> {
    if (verified.status === 'PENDING') return false;
    const { status } = verified;
    const replaceable: string[] = REPLACEABLE[status];
    return this.prisma.$transaction(async (tx) => {
      // refunded_amount never goes down: a slow, outdated answer may hold a lower total.
      const changed = await tx.$executeRaw`
        UPDATE payments SET
          status = ${status},
          approval_code = ${verified.approvalCode},
          paid_amount = ${verified.paidAmount}::numeric,
          paid_currency = ${verified.paidCurrency},
          refunded_amount = GREATEST(refunded_amount, ${verified.refundedAmount}::numeric),
          bakong_hash = COALESCE(${bakongHash}, bakong_hash),
          updated_at = now()
        WHERE tran_id = ${tranId} AND status = ANY(${replaceable}::text[])`;
      if (!changed) return false;

      const { wallet_uid, amount } = toPayment(
        await tx.payments.findUniqueOrThrow({ where: { tran_id: tranId } }),
      );
      if (!wallet_uid) return true;
      if (status === 'APPROVED') {
        await this.wallets.creditTopUp(tx, wallet_uid, amount, tranId);
      } else if (status === 'REFUNDED' && verified.refundedAmount > 0) {
        // Refunded before we ever saw it paid: the customer is owed the rest.
        const rest = addMoney(amount, -verified.refundedAmount);
        const isCredited = await this.wallets.hasTopUp(tx, wallet_uid, tranId);
        if (rest > 0 && !isCredited) {
          await this.wallets.creditTopUp(tx, wallet_uid, rest, tranId);
        }
      }
      return true;
    });
  }
}
