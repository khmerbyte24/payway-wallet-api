import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5440/payway',
  API_KEY: 'a-long-enough-api-key',
  PAYWAY_MERCHANT_ID: 'merchant',
  PAYWAY_API_KEY: 'secret',
  PAYWAY_CALLBACK_URL: 'https://shop.test/api/v1/payway/callback',
  SMTP_URL: 'smtp://localhost:3201',
  MAIL_FROM: 'Shop <no-reply@shop.test>',
};

describe('validateEnv', () => {
  it('fills defaults and converts numbers', () => {
    expect(validateEnv({ ...valid, PORT: '4000' })).toMatchObject({
      PORT: 4000,
      PAYWAY_BASE_URL: 'https://checkout-sandbox.payway.com.kh',
      THROTTLE_LIMIT: 300,
    });
  });

  it('names the invalid variables without printing their values', () => {
    expect(() => validateEnv({ ...valid, API_KEY: 'short' })).toThrow(/API_KEY/);
    expect(() => validateEnv({ ...valid, API_KEY: 'short' })).not.toThrow(/: short/);
  });
});
