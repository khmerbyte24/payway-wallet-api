import { describe, expect, it } from 'vitest';
import { formatRequestTime, signPayway } from './payway.hash.js';

describe('signPayway', () => {
  it('matches a signature computed independently with openssl', () => {
    // printf '%s' '20261216050000merchantTRX1' | openssl dgst -sha512 -hmac secret -binary | base64
    expect(signPayway(['20261216050000', 'merchant', 'TRX1'], 'secret')).toBe('F6PmgoFKk48/ifjSLgc+N+91z9AdAZks6rblRADiWITdRlaTvigMl2B5dl4okcTkDuGOxIxABR4bwwsPvR+3SA==');
  });

  it('treats missing fields as empty strings', () => {
    expect(signPayway(['a', undefined, 'b'], 'k')).toBe(signPayway(['ab'], 'k'));
  });
});

describe('formatRequestTime', () => {
  it('formats the time as YYYYMMDDHHmmss in UTC', () => {
    expect(formatRequestTime(new Date('2026-01-02T03:04:05.678Z'))).toBe('20260102030405');
  });
});
