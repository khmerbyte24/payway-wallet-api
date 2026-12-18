import { Logger } from '@nestjs/common';
import khqr from 'bakong-khqr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { BakongClient } from './bakong.client.js';
import { BakongUnavailableError } from './bakong.errors.js';
import { readTokenExpiry } from './bakong.token.js';

const env = {
  BAKONG_BASE_URL: 'https://bakong.test',
  BAKONG_ACCOUNT_ID: 'shop@aclb',
  BAKONG_TOKEN: 'token-1',
  BAKONG_MERCHANT_NAME: 'My Shop',
  BAKONG_MERCHANT_CITY: 'Phnom Penh',
  BAKONG_TIMEOUT_MS: 1000,
} as Env;

const paid = {
  hash: 'a1b2c3',
  fromAccountId: 'payer@abaa',
  toAccountId: 'shop@aclb',
  currency: 'USD',
  amount: 1.5,
  description: '',
  createdDateMs: 1_797_561_459_547,
  acknowledgedDateMs: 1_797_561_460_000,
};

const fetchMock = vi.fn<typeof fetch>();
const client = new BakongClient(env);

const reply = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('BakongClient.generateQr', () => {
  const request = {
    tranId: 'MXSD91UF497E08FE06CA',
    amount: 1.5,
    currency: 'USD' as const,
    expiresAt: new Date(Date.now() + 15 * 60_000),
  };

  it('makes a valid KHQR for our account, with the payment ID as bill number', async () => {
    const qr = await client.generateQr(request);

    expect(khqr.BakongKHQR.verify(qr.qrString).isValid).toBe(true);
    expect(qr.qrString).toContain('shop@aclb');
    expect(qr.qrString).toContain(request.tranId);
    expect(qr.qrString).toContain('1.50');
    expect(qr.md5).toMatch(/^[0-9a-f]{32}$/);
    expect(qr.qrImage).toMatch(/^data:image\/png;base64,/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an amount KHQR cannot hold', async () => {
    await expect(client.generateQr({ ...request, currency: 'KHR', amount: 100.5 })).rejects.toThrow(
      /KHQR could not be made/,
    );
  });
});

describe('BakongClient.checkPayment', () => {
  it('sends the MD5 with the token and reads a payment', async () => {
    reply({ responseCode: 0, responseMessage: 'Success', errorCode: null, data: paid });

    const result = await client.checkPayment('0123456789abcdef0123456789abcdef');

    expect(result).toEqual({
      status: 'PAID',
      hash: 'a1b2c3',
      amount: 1.5,
      currency: 'USD',
      toAccountId: 'shop@aclb',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://bakong.test/v1/check_transaction_by_md5');
    expect(new Headers(init!.headers).get('authorization')).toBe('Bearer token-1');
    expect(JSON.parse(init!.body as string)).toEqual({ md5: '0123456789abcdef0123456789abcdef' });
  });

  it('reports an unpaid or failed QR without throwing', async () => {
    reply({ responseCode: 1, responseMessage: 'Transaction could not be found', errorCode: 1, data: null });
    expect(await client.checkPayment('x')).toEqual({ status: 'NOT_FOUND' });

    reply({ responseCode: 1, responseMessage: 'Transaction failed', errorCode: 3, data: null });
    expect(await client.checkPayment('x')).toEqual({ status: 'FAILED' });
  });

  it.each([
    ['a rejected token', { responseCode: 1, errorCode: 6, responseMessage: 'Unauthorized' }, 200],
    ['HTTP 401', {}, 401],
    ['an unknown error code', { responseCode: 1, errorCode: 9, responseMessage: 'Down' }, 200],
    ['a payment without its account', { responseCode: 0, data: { ...paid, toAccountId: undefined } }, 200],
  ])('treats %s as Bakong being unavailable', async (_name, body, status) => {
    reply(body, status);
    await expect(client.checkPayment('x')).rejects.toBeInstanceOf(BakongUnavailableError);
  });

  it('treats a network failure or a non-JSON answer as Bakong being unavailable', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(client.checkPayment('x')).rejects.toBeInstanceOf(BakongUnavailableError);

    fetchMock.mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
    await expect(client.checkPayment('x')).rejects.toBeInstanceOf(BakongUnavailableError);
  });
});

const jwt = (payload: object) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
const DAY_S = 86_400;
const nowS = () => Math.floor(Date.now() / 1000);

describe('BakongClient.onModuleInit', () => {
  const start = (token: string, account = 'shop@aclb') => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    new BakongClient({ ...env, BAKONG_ACCOUNT_ID: account, BAKONG_TOKEN: token } as Env).onModuleInit();
    return { warn, error };
  };
  afterEach(() => vi.restoreAllMocks());

  it('warns two weeks before the token expires', () => {
    const { warn, error } = start(jwt({ exp: nowS() + 3 * DAY_S }));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/expires in 2 days/));
    expect(error).not.toHaveBeenCalled();
  });

  it('logs an error once the token has expired', () => {
    const { warn, error } = start(jwt({ exp: nowS() - DAY_S }));
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/expired/));
    expect(warn).not.toHaveBeenCalled();
  });

  it('stays quiet for a fresh token, a token without expiry, or when Bakong is off', () => {
    const calls = [
      start(jwt({ exp: nowS() + 60 * DAY_S })),
      start('opaque-token'),
      start(jwt({ exp: nowS() - DAY_S }), ''),
    ];
    for (const { warn, error } of calls) {
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    }
  });
});

describe('readTokenExpiry', () => {

  it('reads the exp claim of a JWT', () => {
    expect(readTokenExpiry(jwt({ exp: 1_800_000_000 }))).toEqual(new Date(1_800_000_000_000));
  });

  it('returns null for anything else', () => {
    expect(readTokenExpiry('not-a-jwt')).toBeNull();
    expect(readTokenExpiry(jwt({ sub: 'x' }))).toBeNull();
    expect(readTokenExpiry('a.%%%.c')).toBeNull();
  });
});
