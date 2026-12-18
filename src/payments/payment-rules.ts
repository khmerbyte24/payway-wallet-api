import { hasValidDecimals, MAX_DECIMALS } from '../common/money.js';
import type { Currency } from '../payway/payway.types.js';
import { acceptsKhr, type PaymentOption } from './payment-options.js';

const MIN_AMOUNT: Record<Currency, number> = { USD: 0.01, KHR: 100 };

/** Returns why PayWay or Bakong would refuse this amount, or null when it is valid. */
export function findAmountProblem(
  amount: number,
  currency: Currency,
  paymentOption: PaymentOption,
): string | null {
  if (currency !== 'USD' && !acceptsKhr(paymentOption)) {
    return `${paymentOption} only supports USD`;
  }
  if (amount < MIN_AMOUNT[currency]) {
    return `amount must be at least ${MIN_AMOUNT[currency]} ${currency}`;
  }
  if (!hasValidDecimals(amount, currency)) {
    return `${currency} amounts allow at most ${MAX_DECIMALS[currency]} decimal places`;
  }
  return null;
}
