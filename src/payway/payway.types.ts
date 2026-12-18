export const CURRENCIES = ['USD', 'KHR'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const PAYWAY_PAYMENT_OPTIONS = ['abapay_khqr', 'wechat', 'alipay'] as const;
export type PaywayPaymentOption = (typeof PAYWAY_PAYMENT_OPTIONS)[number];

/** PRE-AUTH is left out because this API only creates "purchase" transactions. */
export const PAYWAY_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'REFUNDED',
  'CANCELLED',
] as const;
export type PaywayStatus = (typeof PAYWAY_STATUSES)[number];

export interface GenerateQrRequest {
  tranId: string;
  amount: number;
  currency: Currency;
  paymentOption: PaywayPaymentOption;
  lifetimeMinutes: number;
}

export interface GeneratedQr {
  qrString: string;
  qrImage: string;
  deeplink: string | null;
  appStoreUrl: string | null;
  playStoreUrl: string | null;
}

/** A paid transaction from PayWay's list. */
export interface ListedTransaction extends VerifiedTransaction {
  tranId: string;
  /** YYYY-MM-DD in Cambodian time. */
  day: string;
  originalCurrency: string;
}

export interface VerifiedTransaction {
  status: PaywayStatus;
  originalAmount: number;
  paidAmount: number | null;
  paidCurrency: string | null;
  refundedAmount: number;
  approvalCode: string | null;
}
