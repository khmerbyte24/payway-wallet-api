import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptMerchantAuth, PAYWAY_RSA_KEY } from '../../test/fake-payway.js';
import { encryptForPayway, isPublicKeyPem } from './payway.rsa.js';

describe('encryptForPayway', () => {
  it('can be decrypted by PayWay, also when longer than one chunk', () => {
    const data = { mc_id: 'm'.repeat(150), tran_id: 'TRX1', refund_amount: 1.5 };
    const encrypted = encryptForPayway(data, PAYWAY_RSA_KEY);
    expect(Buffer.from(encrypted, 'base64')).toHaveLength(256);
    expect(decryptMerchantAuth(encrypted)).toEqual(data);
  });
});

describe('isPublicKeyPem', () => {
  it('accepts only an RSA public key', () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
    expect(isPublicKeyPem(PAYWAY_RSA_KEY)).toBe(true);
    expect(isPublicKeyPem(privateKey.export({ type: 'pkcs1', format: 'pem' }))).toBe(false);
    expect(isPublicKeyPem('-----BEGIN PUBLIC KEY-----\nbroken\n-----END PUBLIC KEY-----')).toBe(false);
    expect(isPublicKeyPem(undefined)).toBe(false);
  });
});
