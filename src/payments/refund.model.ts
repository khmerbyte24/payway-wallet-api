import { toNumber } from '../database/numeric.js';
import type { refunds } from '../generated/prisma/client.js';

/**
 * PROCESSING: sent, or about to be, with no certain answer yet. The money stays
 * out of the wallet until PayWay shows what happened.
 */
export const REFUND_STATUSES = ['PROCESSING', 'SUCCEEDED', 'FAILED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];

export interface Refund {
  uid: string;
  tran_id: string;
  /** Chosen by the caller, so that a retry is not a second refund. */
  reference: string;
  amount: number;
  /** PayWay's refunded total just before this refund, to recognize its effect. */
  refunded_before: number;
  status: RefundStatus;
  reason: string | null;
  /** The admin who asked, or null when it was the API key. */
  requester_uid: string | null;
  failure_code: string | null;
  failure_message: string | null;
  last_checked_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const toRefund = (row: refunds): Refund => ({
  ...row,
  amount: toNumber(row.amount),
  refunded_before: toNumber(row.refunded_before),
  status: row.status as RefundStatus,
});
