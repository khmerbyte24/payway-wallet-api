import { toNumber, toNumberOrNull } from '../database/numeric.js';
import type { Payment as PaymentRow } from '../generated/prisma/client.js';
import type { Currency, PaymentOption } from '../payway/payway.types.js';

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
  tranId: string;
  orderId: string;
  /** The wallet this payment tops up, or null for an ordinary order. */
  walletId: string | null;
  amount: number;
  currency: Currency;
  paymentOption: PaymentOption;
  status: PaymentStatus;
  qrString: string | null;
  deeplink: string | null;
  approvalCode: string | null;
  paidAmount: number | null;
  paidCurrency: string | null;
  refundedAmount: number;
  expiresAt: Date;
  /** When the pending payments job last asked PayWay about this payment. */
  lastCheckedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** The database's CHECK constraints keep currency and status to their lists. */
export const toPayment = (row: PaymentRow): Payment => ({
  ...row,
  amount: toNumber(row.amount),
  currency: row.currency as Currency,
  paymentOption: row.paymentOption as PaymentOption,
  status: row.status as PaymentStatus,
  paidAmount: toNumberOrNull(row.paidAmount),
  refundedAmount: toNumber(row.refundedAmount),
});
