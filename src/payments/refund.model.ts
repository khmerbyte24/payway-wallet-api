import { toNumber } from '../database/numeric.js';
import type { Refund as RefundRow } from '../generated/prisma/client.js';

/**
 * PROCESSING: sent, or about to be, with no certain answer yet. The money stays
 * out of the wallet until PayWay shows what happened.
 */
export const REFUND_STATUSES = ['PROCESSING', 'SUCCEEDED', 'FAILED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export interface Refund {
  id: string;
  tranId: string;
  /** Chosen by the caller, so that a retry is not a second refund. */
  reference: string;
  amount: number;
  /** PayWay's refunded total just before this refund, to recognize its effect. */
  refundedBefore: number;
  status: RefundStatus;
  reason: string | null;
  /** The admin who asked, or null when it was the API key. */
  requestedBy: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  lastCheckedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export const toRefund = (row: RefundRow): Refund => ({
  ...row,
  amount: toNumber(row.amount),
  refundedBefore: toNumber(row.refundedBefore),
  status: row.status as RefundStatus,
});
