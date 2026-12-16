import { describe, expect, it } from 'vitest';
import { findAmountProblem } from './payment-rules.js';

describe('findAmountProblem', () => {
  it.each([
    [0.01, 'USD', 'abapay_khqr'],
    [19.99, 'USD', 'wechat'],
    [100, 'KHR', 'abapay_khqr'],
  ] as const)('accepts %s %s with %s', (amount, currency, option) => {
    expect(findAmountProblem(amount, currency, option)).toBeNull();
  });

  it.each([
    [0.001, 'USD', 'abapay_khqr'],
    [1.234, 'USD', 'abapay_khqr'],
    [99, 'KHR', 'abapay_khqr'],
    [100.5, 'KHR', 'abapay_khqr'],
    [5000, 'KHR', 'wechat'],
    [5000, 'KHR', 'alipay'],
  ] as const)('refuses %s %s with %s', (amount, currency, option) => {
    expect(findAmountProblem(amount, currency, option)).toEqual(expect.any(String));
  });
});
