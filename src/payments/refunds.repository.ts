import { Injectable } from '@nestjs/common';
import { addMoney } from '../common/money.js';
import { PrismaService, type Db } from '../database/prisma.service.js';
import { WalletsRepository, type HoldResult } from '../wallets/wallets.repository.js';
import { toPayment, type Payment } from './payment.model.js';
import { toRefund, type Refund } from './refund.model.js';

export type NewRefund = Pick<
  Refund,
  'tran_id' | 'reference' | 'amount' | 'refunded_before' | 'reason' | 'requester_uid'
>;

export type StartResult =
  | { outcome: 'started' | 'exists'; refund: Refund }
  | { outcome: 'busy' | 'outdated' | 'too-much' | Exclude<HoldResult, 'held'> };

export interface RefundFailure {
  code: string;
  message: string;
}

/** Every change locks the payment first and the wallet second, like a top-up does. */
@Injectable()
export class RefundsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wallets: WalletsRepository,
  ) {}

  async findByReference(tran_id: string, reference: string): Promise<Refund | null> {
    const row = await this.prisma.refunds.findUnique({
      where: { tran_id_reference: { tran_id, reference } },
    });
    return row && toRefund(row);
  }

  async findByPayment(tran_id: string): Promise<Refund[]> {
    const rows = await this.prisma.refunds.findMany({
      where: { tran_id },
      orderBy: { created_at: 'asc' },
    });
    return rows.map(toRefund);
  }

  /** Records the refund and takes the money out of the wallet, before PayWay is asked. */
  start(input: NewRefund): Promise<StartResult> {
    return this.prisma.$transaction(async (tx): Promise<StartResult> => {
      const payment = await lockPayment(tx, input.tran_id);
      const { tran_id, reference, amount, refunded_before } = input;

      const existing = await tx.refunds.findUnique({
        where: { tran_id_reference: { tran_id, reference } },
      });
      if (existing) return { outcome: 'exists', refund: toRefund(existing) };
      if ((await tx.refunds.count({ where: { tran_id, status: 'PROCESSING' } })) > 0) {
        return { outcome: 'busy' };
      }
      // Another refund finished after PayWay gave us this total.
      if (refunded_before < payment.refunded_amount) return { outcome: 'outdated' };
      if (addMoney(refunded_before, amount) > payment.amount) return { outcome: 'too-much' };

      const refund = toRefund(
        await tx.refunds.create({ data: { ...input, status: 'PROCESSING' } }),
      );
      if (payment.wallet_uid) {
        const held = await this.wallets.holdRefund(tx, payment.wallet_uid, refund);
        if (held !== 'held') {
          await tx.refunds.delete({ where: { uid: refund.uid } });
          return { outcome: held };
        }
      }
      return { outcome: 'started', refund };
    });
  }

  /** Returns false when the refund was already settled. */
  succeed({ uid, tran_id }: Refund, totalRefunded: number): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const payment = await lockPayment(tx, tran_id);
      const settled = await tx.refunds.updateMany({
        where: { uid, status: 'PROCESSING' },
        data: { status: 'SUCCEEDED' },
      });
      if (!settled.count) return false;
      await tx.payments.update({
        where: { tran_id },
        data: {
          status: 'REFUNDED',
          refunded_amount: Math.max(payment.refunded_amount, totalRefunded),
        },
      });
      return true;
    });
  }

  /** Puts the money back in the wallet. Only for refunds that certainly did not happen. */
  fail({ uid, tran_id, amount }: Refund, failure: RefundFailure): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const payment = await lockPayment(tx, tran_id);
      const settled = await tx.refunds.updateMany({
        where: { uid, status: 'PROCESSING' },
        data: {
          status: 'FAILED',
          failure_code: failure.code.slice(0, 20),
          failure_message: failure.message.slice(0, 255),
        },
      });
      if (!settled.count) return false;
      if (payment.wallet_uid) {
        await this.wallets.releaseRefund(tx, payment.wallet_uid, { uid, amount });
      }
      return true;
    });
  }

  /**
   * Picks refunds to look up, and stamps them so that no other server does too.
   * Due 1 minute after they were made or last checked, and less often with age.
   */
  async claimDue(limit: number): Promise<Refund[]> {
    const claimed = await this.prisma.$queryRaw<{ uid: string }[]>`
      UPDATE refunds SET last_checked_at = now()
      WHERE uid IN (
        SELECT uid FROM refunds
        WHERE status = 'PROCESSING'
          AND COALESCE(last_checked_at, created_at) < now() - LEAST(
            GREATEST((now() - created_at) / 10, interval '1 minute'), interval '1 hour')
        ORDER BY COALESCE(last_checked_at, created_at)
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING uid::text`;
    if (claimed.length === 0) return [];
    const rows = await this.prisma.refunds.findMany({
      where: { uid: { in: claimed.map(({ uid }) => uid) } },
    });
    // In the order they were claimed: the longest due first.
    const byUid = new Map(rows.map((row) => [row.uid, toRefund(row)]));
    return claimed.flatMap(({ uid }) => byUid.get(uid) ?? []);
  }

  /** What our own refunds explain of PayWay's refunded total. */
  async sumRefunds(tranId: string): Promise<number> {
    const refunds = await this.findByPayment(tranId);
    return refunds
      .filter(({ status }) => status !== 'FAILED')
      .reduce((total, { amount }) => addMoney(total, amount), 0);
  }
}

/** Locks the payment row until the transaction ends, then reads it. */
async function lockPayment(db: Db, tranId: string): Promise<Payment> {
  await db.$queryRaw`SELECT 1 FROM payments WHERE tran_id = ${tranId} FOR UPDATE`;
  return toPayment(await db.payments.findUniqueOrThrow({ where: { tran_id: tranId } }));
}
