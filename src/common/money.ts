import type { Currency } from '../payway/payway.types.js';

export const MAX_DECIMALS: Record<Currency, number> = { USD: 2, KHR: 0 };

const toHundredths = (amount: number): number => Math.round(amount * 100);

/** Adds in whole hundredths, so that 0.1 + 0.2 is exactly 0.3. */
export function addMoney(a: number, b: number): number {
  return (toHundredths(a) + toHundredths(b)) / 100;
}

export function isSameAmount(a: number, b: number): boolean {
  return toHundredths(a) === toHundredths(b);
}

export function hasValidDecimals(amount: number, currency: Currency): boolean {
  return Number(amount.toFixed(MAX_DECIMALS[currency])) === amount;
}
