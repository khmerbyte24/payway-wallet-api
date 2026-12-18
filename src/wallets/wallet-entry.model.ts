import { toNumber } from '../database/numeric.js';
import type { WalletEntry as WalletEntryRow } from '../generated/prisma/client.js';

/**
 * REFUND: money going back to the customer's bank.
 * REVERSAL: a REFUND undone, because PayWay did not refund it.
 */
export const ENTRY_TYPES = ['TOPUP', 'SPEND', 'REFUND', 'REVERSAL'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** One ledger line. The database refuses to update or delete these. */
export interface WalletEntry {
  /** A bigint in the database, kept as a string so that it never loses digits. */
  id: string;
  walletId: string;
  type: EntryType;
  /** Positive for money in, negative for money out. */
  amount: number;
  balanceAfter: number;
  /** PayWay tran_id for a TOPUP, your purchase ID for a SPEND, otherwise the refund ID. */
  reference: string;
  createdAt: Date;
}

export const toWalletEntry = (row: WalletEntryRow): WalletEntry => ({
  ...row,
  id: row.id.toString(),
  type: row.type as EntryType,
  amount: toNumber(row.amount),
  balanceAfter: toNumber(row.balanceAfter),
});
