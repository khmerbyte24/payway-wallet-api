import { toNumber } from '../database/numeric.js';
import type { Wallet as WalletRow } from '../generated/prisma/client.js';
import type { Currency } from '../payway/payway.types.js';

/** One balance per user and currency. Changed only together with a WalletEntry. */
export interface Wallet {
  id: string;
  userId: string;
  currency: Currency;
  balance: number;
  createdAt: Date;
  updatedAt: Date;
}

export const toWallet = (row: WalletRow): Wallet => ({
  ...row,
  currency: row.currency as Currency,
  balance: toNumber(row.balance),
});
