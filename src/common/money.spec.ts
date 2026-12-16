import { describe, expect, it } from 'vitest';
import { addMoney, hasValidDecimals, isSameAmount } from './money.js';

describe('addMoney', () => {
  it('adds without floating point drift', () => {
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(addMoney(10, -2.35)).toBe(7.65);
    expect(addMoney(999_999_999_999.98, 0.01)).toBe(999_999_999_999.99);
  });
});

describe('hasValidDecimals', () => {
  it('allows cents for USD and whole numbers for KHR', () => {
    expect(hasValidDecimals(1.25, 'USD')).toBe(true);
    expect(hasValidDecimals(1.255, 'USD')).toBe(false);
    expect(hasValidDecimals(100, 'KHR')).toBe(true);
    expect(hasValidDecimals(100.5, 'KHR')).toBe(false);
  });
});

describe('isSameAmount', () => {
  it('ignores floating point noise but not a cent', () => {
    expect(isSameAmount(0.1 + 0.2, 0.3)).toBe(true);
    expect(isSameAmount(10, 9.99)).toBe(false);
  });
});
