import { toNumber } from '../database/numeric.js';
import type { wallets } from '../generated/prisma/client.js';
import type { Currency } from '../payway/payway.types.js';

/** One balance per user and currency. Changed only together with a WalletEntry. */
export interface Wallet {
  uid: string;
  user_uid: string;
  currency: Currency;
  balance: number;
  created_at: Date;
  updated_at: Date;
}

export const toWallet = (row: wallets): Wallet => ({
  ...row,
  currency: row.currency as Currency,
  balance: toNumber(row.balance),
});
