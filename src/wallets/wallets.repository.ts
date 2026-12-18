import { Injectable } from '@nestjs/common';
import { addMoney } from '../common/money.js';
import { isForeignKeyViolation } from '../database/postgres-errors.js';
import { PrismaService, type Db } from '../database/prisma.service.js';
import type { Currency } from '../payway/payway.types.js';
import { toWalletEntry, type EntryType, type WalletEntry } from './wallet-entry.model.js';
import { toWallet, type Wallet } from './wallet.model.js';

export type SpendResult =
  | { outcome: 'spent' | 'already-spent'; entry: WalletEntry }
  | { outcome: 'no-wallet' | 'insufficient-balance' };

export type HoldResult = 'held' | 'not-credited' | 'insufficient-balance';

type RefundRef = { uid: string; amount: number };

@Injectable()
export class WalletsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns null when the user does not exist. */
  async findOrCreate(user_uid: string, currency: Currency): Promise<Wallet | null> {
    try {
      await this.prisma.wallets.createMany({ data: [{ user_uid, currency }], skipDuplicates: true });
    } catch (error) {
      if (isForeignKeyViolation(error)) return null;
      throw error;
    }
    return toWallet(
      await this.prisma.wallets.findUniqueOrThrow({
        where: { user_uid_currency: { user_uid, currency } },
      }),
    );
  }

  async isOwnedBy(walletUid: string, user_uid: string): Promise<boolean> {
    return (await this.prisma.wallets.count({ where: { uid: walletUid, user_uid } })) > 0;
  }

  async findByUser(user_uid: string): Promise<Wallet[]> {
    const rows = await this.prisma.wallets.findMany({
      where: { user_uid },
      orderBy: { currency: 'asc' },
    });
    return rows.map(toWallet);
  }

  /** Runs in the caller's transaction, next to the change that earned the credit. */
  async creditTopUp(db: Db, walletUid: string, amount: number, tranId: string): Promise<void> {
    const wallet = await lockWallet(db, walletUid);
    await this.record(db, wallet, 'TOPUP', amount, tranId);
  }

  async hasTopUp(db: Db, walletUid: string, tranId: string): Promise<boolean> {
    const entries = await db.wallet_entries.count({
      where: { wallet_uid: walletUid, type: 'TOPUP', reference: tranId },
    });
    return entries > 0;
  }

  /**
   * Takes the money out before PayWay is asked to refund it, so that the
   * customer cannot spend it in the meantime. Runs in the caller's transaction.
   */
  async holdRefund(
    db: Db,
    walletUid: string,
    refund: RefundRef & { tran_id: string },
  ): Promise<HoldResult> {
    const wallet = await lockWallet(db, walletUid);
    const isCredited = await this.hasTopUp(db, walletUid, refund.tran_id);
    if (!isCredited) return 'not-credited';
    if (wallet.balance < refund.amount) return 'insufficient-balance';
    await this.record(db, wallet, 'REFUND', -refund.amount, refund.uid);
    return 'held';
  }

  /** Undoes holdRefund. */
  async releaseRefund(db: Db, walletUid: string, refund: RefundRef): Promise<void> {
    const wallet = await lockWallet(db, walletUid);
    await this.record(db, wallet, 'REVERSAL', refund.amount, refund.uid);
  }

  /** The row lock makes purchases on one wallet wait for each other. */
  spend(
    userUid: string,
    currency: Currency,
    amount: number,
    reference: string,
  ): Promise<SpendResult> {
    return this.prisma.$transaction(async (tx): Promise<SpendResult> => {
      const [locked] = await tx.$queryRaw<{ uid: string }[]>`
        SELECT uid::text FROM wallets
        WHERE user_uid = ${userUid}::uuid AND currency = ${currency} FOR UPDATE`;
      if (!locked) return { outcome: 'no-wallet' };
      const wallet = toWallet(await tx.wallets.findUniqueOrThrow({ where: { uid: locked.uid } }));

      const previous = await tx.wallet_entries.findUnique({
        where: { wallet_uid_type_reference: { wallet_uid: wallet.uid, type: 'SPEND', reference } },
      });
      if (previous) return { outcome: 'already-spent', entry: toWalletEntry(previous) };
      if (wallet.balance < amount) return { outcome: 'insufficient-balance' };

      const entry = await this.record(tx, wallet, 'SPEND', -amount, reference);
      return { outcome: 'spent', entry };
    });
  }

  async findEntries(
    user_uid: string,
    currency: Currency,
    limit: number,
    beforeId?: string,
  ): Promise<WalletEntry[]> {
    const wallet = await this.prisma.wallets.findUnique({
      where: { user_uid_currency: { user_uid, currency } },
    });
    if (!wallet) return [];
    const rows = await this.prisma.wallet_entries.findMany({
      where: { wallet_uid: wallet.uid, ...(beforeId && { id: { lt: BigInt(beforeId) } }) },
      orderBy: { id: 'desc' },
      take: limit,
    });
    return rows.map(toWalletEntry);
  }

  /** The only place a balance changes. The wallet row must already be locked. */
  private async record(
    db: Db,
    wallet: Wallet,
    type: EntryType,
    amount: number,
    reference: string,
  ): Promise<WalletEntry> {
    const balance_after = addMoney(wallet.balance, amount);
    await db.wallets.update({ where: { uid: wallet.uid }, data: { balance: balance_after } });
    return toWalletEntry(
      await db.wallet_entries.create({
        data: { wallet_uid: wallet.uid, type, amount, balance_after, reference },
      }),
    );
  }
}

/** Locks the wallet row until the transaction ends, then reads it. */
async function lockWallet(db: Db, uid: string): Promise<Wallet> {
  await db.$queryRaw`SELECT 1 FROM wallets WHERE uid = ${uid}::uuid FOR UPDATE`;
  return toWallet(await db.wallets.findUniqueOrThrow({ where: { uid } }));
}
