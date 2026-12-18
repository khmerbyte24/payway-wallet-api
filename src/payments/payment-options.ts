import { PAYWAY_PAYMENT_OPTIONS, type PaywayPaymentOption } from '../payway/payway.types.js';

/** A KHQR that we make ourselves and that pays straight into our Bakong account. */
export const BAKONG_KHQR = 'bakong_khqr';

/** Every way to pay: through PayWay, or through Bakong directly. */
export const PAYMENT_OPTIONS = [...PAYWAY_PAYMENT_OPTIONS, BAKONG_KHQR] as const;
export type PaymentOption = (typeof PAYMENT_OPTIONS)[number];

/** KHQR can be paid from any Cambodian banking app, so it takes KHR as well as USD. */
const KHR_OPTIONS: readonly PaymentOption[] = ['abapay_khqr', BAKONG_KHQR];

export const acceptsKhr = (option: PaymentOption): boolean => KHR_OPTIONS.includes(option);

export const isPaywayOption = (option: PaymentOption): option is PaywayPaymentOption =>
  option !== BAKONG_KHQR;
