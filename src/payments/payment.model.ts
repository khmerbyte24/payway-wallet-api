import { toNumber, toNumberOrNull } from '../database/numeric.js';
import type { payments } from '../generated/prisma/client.js';
import type { Currency } from '../payway/payway.types.js';
import type { PaymentOption } from './payment-options.js';

/**
 * FAILED: PayWay never gave us a QR, so the customer had nothing to pay.
 * EXPIRED: the QR ran out unpaid.
 */
export const PAYMENT_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'REFUNDED',
  'CANCELLED',
  'FAILED',
  'EXPIRED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface Payment {
  tran_id: string;
  order_id: string;
  /** The wallet this payment tops up, or null for an ordinary order. */
  wallet_uid: string | null;
  amount: number;
  currency: Currency;
  payment_option: PaymentOption;
  status: PaymentStatus;
  qr_string: string | null;
  deeplink: string | null;
  approval_code: string | null;
  /** For bakong_khqr: MD5 of the KHQR string, which is how Bakong finds its payment. */
  qr_md5: string | null;
  /** For bakong_khqr: Bakong's hash of the transaction that paid it. */
  bakong_hash: string | null;
  paid_amount: number | null;
  paid_currency: string | null;
  refunded_amount: number;
  expires_at: Date;
  /** When the pending payments job last asked PayWay about this payment. */
  last_checked_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/** The database's CHECK constraints keep currency and status to their lists. */
export const toPayment = (row: payments): Payment => ({
  ...row,
  amount: toNumber(row.amount),
  currency: row.currency as Currency,
  payment_option: row.payment_option as PaymentOption,
  status: row.status as PaymentStatus,
  paid_amount: toNumberOrNull(row.paid_amount),
  refunded_amount: toNumber(row.refunded_amount),
});
