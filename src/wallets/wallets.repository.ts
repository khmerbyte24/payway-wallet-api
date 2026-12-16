import { Injectable } from '@nestjs/common';
import { DataSource, LessThan, type EntityManager } from 'typeorm';
import { addMoney } from '../common/money.js';
import { isForeignKeyViolation } from '../database/postgres-errors.js';
import type { Currency } from '../payway/payway.types.js';
import { WalletEntry, type EntryType } from './wallet-entry.entity.js';
import { Wallet } from './wallet.entity.js';

export type SpendResult =
  | { outcome: 'spent' | 'already-spent'; entry: WalletEntry }
  | { outcome: 'no-wallet' | 'insufficient-balance' };

export type HoldResult = 'held' | 'not-credited' | 'insufficient-balance';

type RefundRef = { id: string; amount: number };

@Injectable()
export class WalletsRepository {
  constructor(private readonly dataSource: DataSource) {}

  /** Returns null when the user does not exist. */
  async findOrCreate(userId: string, currency: Currency): Promise<Wallet | null> {
    try {
      await this.dataSource
        .createQueryBuilder()
        .insert()
        .into(Wallet)
        .values({ userId, currency })
        .orIgnore()
        .execute();
    } catch (error) {
      if (isForeignKeyViolation(error)) return null;
      throw error;
    }
    return this.dataSource.manager.findOneByOrFail(Wallet, { userId, currency });
  }

  isOwnedBy(walletId: string, userId: string): Promise<boolean> {
    return this.dataSource.manager.existsBy(Wallet, { id: walletId, userId });
  }

  findByUser(userId: string): Promise<Wallet[]> {
    return this.dataSource.manager.find(Wallet, { where: { userId }, order: { currency: 'ASC' } });
  }

  /** Runs in the caller's transaction, next to the change that earned the credit. */
  async creditTopUp(
    manager: EntityManager,
    walletId: string,
    amount: number,
    tranId: string,
  ): Promise<void> {
    const wallet = await lockWallet(manager, walletId);
    await this.record(manager, wallet, 'TOPUP', amount, tranId);
  }

  hasTopUp(manager: EntityManager, walletId: string, tranId: string): Promise<boolean> {
    return manager.existsBy(WalletEntry, { walletId, type: 'TOPUP', reference: tranId });
  }

  /**
   * Takes the money out before PayWay is asked to refund it, so that the
   * customer cannot spend it in the meantime. Runs in the caller's transaction.
   */
  async holdRefund(
    manager: EntityManager,
    walletId: string,
    refund: RefundRef & { tranId: string },
  ): Promise<HoldResult> {
    const wallet = await lockWallet(manager, walletId);
    const isCredited = await this.hasTopUp(manager, walletId, refund.tranId);
    if (!isCredited) return 'not-credited';
    if (wallet.balance < refund.amount) return 'insufficient-balance';
    await this.record(manager, wallet, 'REFUND', -refund.amount, refund.id);
    return 'held';
  }

  /** Undoes holdRefund. */
  async releaseRefund(manager: EntityManager, walletId: string, refund: RefundRef): Promise<void> {
    const wallet = await lockWallet(manager, walletId);
    await this.record(manager, wallet, 'REVERSAL', refund.amount, refund.id);
  }

  /** The row lock makes purchases on one wallet wait for each other. */
  spend(
    userId: string,
    currency: Currency,
    amount: number,
    reference: string,
  ): Promise<SpendResult> {
    return this.dataSource.transaction(async (manager): Promise<SpendResult> => {
      const wallet = await manager.findOne(Wallet, {
        where: { userId, currency },
        lock: { mode: 'pessimistic_write' },
      });
      if (!wallet) return { outcome: 'no-wallet' };

      const previous = await manager.findOneBy(WalletEntry, {
        walletId: wallet.id,
        type: 'SPEND',
        reference,
      });
      if (previous) return { outcome: 'already-spent', entry: previous };
      if (wallet.balance < amount) return { outcome: 'insufficient-balance' };

      const entry = await this.record(manager, wallet, 'SPEND', -amount, reference);
      return { outcome: 'spent', entry };
    });
  }

  async findEntries(
    userId: string,
    currency: Currency,
    limit: number,
    beforeId?: string,
  ): Promise<WalletEntry[]> {
    const { manager } = this.dataSource;
    const wallet = await manager.findOneBy(Wallet, { userId, currency });
    if (!wallet) return [];
    return manager.find(WalletEntry, {
      where: { walletId: wallet.id, ...(beforeId && { id: LessThan(beforeId) }) },
      order: { id: 'DESC' },
      take: limit,
    });
  }

  /** The only place a balance changes. The wallet row must already be locked. */
  private async record(
    manager: EntityManager,
    wallet: Wallet,
    type: EntryType,
    amount: number,
    reference: string,
  ): Promise<WalletEntry> {
    const balanceAfter = addMoney(wallet.balance, amount);
    await manager.update(Wallet, { id: wallet.id }, { balance: balanceAfter });
    return manager.save(
      manager.create(WalletEntry, { walletId: wallet.id, type, amount, balanceAfter, reference }),
    );
  }
}

function lockWallet(manager: EntityManager, id: string): Promise<Wallet> {
  return manager.findOneOrFail(Wallet, { where: { id }, lock: { mode: 'pessimistic_write' } });
}
