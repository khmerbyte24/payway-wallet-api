import type { Currency } from '../payway/payway.types.js';

export interface BakongQrRequest {
  /** Our payment ID. It goes into the QR as the bill number, so the payer sees it. */
  tranId: string;
  amount: number;
  currency: Currency;
  expiresAt: Date;
}

export interface BakongQr {
  qrString: string;
  /** MD5 of qrString: how Bakong finds the payment of this exact QR. */
  md5: string;
  /** A PNG of the QR as a data URL, ready for an <img>. */
  qrImage: string;
}

/**
 * What Bakong knows about a QR.
 * FAILED: a payment was tried and did not go through. The QR can still be paid.
 */
export type BakongPayment =
  | { status: 'PAID'; hash: string; amount: number; currency: string; toAccountId: string }
  | { status: 'NOT_FOUND' | 'FAILED' };
