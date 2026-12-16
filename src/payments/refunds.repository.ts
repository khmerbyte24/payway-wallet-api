import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { addMoney } from '../common/money.js';
import { WalletsRepository, type HoldResult } from '../wallets/wallets.repository.js';
import { Payment } from './payment.entity.js';
import { Refund } from './refund.entity.js';

export type NewRefund = Pick<
  Refund,
  'tranId' | 'reference' | 'amount' | 'refundedBefore' | 'reason' | 'requestedBy'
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
    private readonly dataSource: DataSource,
    private readonly wallets: WalletsRepository,
  ) {}

  findByReference(tranId: string, reference: string): Promise<Refund | null> {
    return this.dataSource.manager.findOneBy(Refund, { tranId, reference });
  }

  findByPayment(tranId: string): Promise<Refund[]> {
    return this.dataSource.manager.find(Refund, { where: { tranId }, order: { createdAt: 'ASC' } });
  }

  /** Records the refund and takes the money out of the wallet, before PayWay is asked. */
  start(input: NewRefund): Promise<StartResult> {
    return this.dataSource.transaction(async (manager): Promise<StartResult> => {
      const payment = await lockPayment(manager, input.tranId);
      const { tranId, reference, amount, refundedBefore } = input;

      const existing = await manager.findOneBy(Refund, { tranId, reference });
      if (existing) return { outcome: 'exists', refund: existing };
      if (await manager.existsBy(Refund, { tranId, status: 'PROCESSING' })) {
        return { outcome: 'busy' };
      }
      // Another refund finished after PayWay gave us this total.
      if (refundedBefore < payment.refundedAmount) return { outcome: 'outdated' };
      if (addMoney(refundedBefore, amount) > payment.amount) return { outcome: 'too-much' };

      const refund = await manager.save(manager.create(Refund, { ...input, status: 'PROCESSING' }));
      if (payment.walletId) {
        const held = await this.wallets.holdRefund(manager, payment.walletId, refund);
        if (held !== 'held') {
          await manager.delete(Refund, { id: refund.id });
          return { outcome: held };
        }
      }
      return { outcome: 'started', refund };
    });
  }

  /** Returns false when the refund was already settled. */
  succeed({ id, tranId }: Refund, totalRefunded: number): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const payment = await lockPayment(manager, tranId);
      const settled = await manager.update(
        Refund,
        { id, status: 'PROCESSING' },
        { status: 'SUCCEEDED' },
      );
      if (!settled.affected) return false;
      await manager.update(
        Payment,
        { tranId },
        {
          status: 'REFUNDED',
          refundedAmount: Math.max(payment.refundedAmount, totalRefunded),
        },
      );
      return true;
    });
  }

  /** Puts the money back in the wallet. Only for refunds that certainly did not happen. */
  fail({ id, tranId, amount }: Refund, failure: RefundFailure): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const payment = await lockPayment(manager, tranId);
      const settled = await manager.update(
        Refund,
        { id, status: 'PROCESSING' },
        {
          status: 'FAILED',
          failureCode: failure.code.slice(0, 20),
          failureMessage: failure.message.slice(0, 255),
        },
      );
      if (!settled.affected) return false;
      if (payment.walletId) {
        await this.wallets.releaseRefund(manager, payment.walletId, { id, amount });
      }
      return true;
    });
  }

  /**
   * Picks refunds to look up, and stamps them so that no other server does too.
   * Due 1 minute after they were made or last checked, and less often with age.
   */
  async claimDue(limit: number): Promise<Refund[]> {
    const [rows] = (await this.dataSource.query(
      `UPDATE refunds SET last_checked_at = now()
       WHERE id IN (
         SELECT id FROM refunds
         WHERE status = 'PROCESSING'
           AND COALESCE(last_checked_at, created_at) < now() - LEAST(
             GREATEST((now() - created_at) / 10, interval '1 minute'), interval '1 hour')
         ORDER BY COALESCE(last_checked_at, created_at)
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id`,
      [limit],
    )) as [{ id: string }[], number];
    return Promise.all(
      rows.map(({ id }) => this.dataSource.manager.findOneByOrFail(Refund, { id })),
    );
  }

  /** What our own refunds explain of PayWay's refunded total. */
  async sumRefunds(tranId: string): Promise<number> {
    const refunds = await this.findByPayment(tranId);
    return refunds
      .filter(({ status }) => status !== 'FAILED')
      .reduce((total, { amount }) => addMoney(total, amount), 0);
  }
}

function lockPayment(manager: EntityManager, tranId: string): Promise<Payment> {
  return manager.findOneOrFail(Payment, {
    where: { tranId },
    lock: { mode: 'pessimistic_write' },
  });
}
