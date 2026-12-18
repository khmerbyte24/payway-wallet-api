import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { PaywayClient } from './payway.client.js';
import { PaywayRejectedError, PaywayUnavailableError } from './payway.errors.js';
import { signPayway } from './payway.hash.js';

const env = {
  PAYWAY_BASE_URL: 'https://payway.test',
  PAYWAY_MERCHANT_ID: 'merchant',
  PAYWAY_API_KEY: 'secret',
  PAYWAY_CALLBACK_URL: 'https://shop.test/callback',
  PAYWAY_QR_TEMPLATE: 'template3_color',
  PAYWAY_TIMEOUT_MS: 1000,
} as Env;

const qrRequest = {
  tranId: 'TRX1',
  amount: 1.5,
  currency: 'USD' as const,
  paymentOption: 'abapay_khqr' as const,
  lifetimeMinutes: 15,
};

const qrBody = {
  qrString: '000201',
  qrImage: 'data:image/png;base64,AAAA',
  abapay_deeplink: 'abamobilebank://x',
  app_store: 'https://app',
  play_store: 'https://play',
  status: { code: '0', message: 'Success.' },
};

const fetchMock = vi.fn<typeof fetch>();
const client = new PaywayClient(env);

const reply = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

const sentRequest = () => {
  const [url, init] = fetchMock.mock.calls[0]!;
  return { url, body: JSON.parse(init!.body as string) as Record<string, unknown> };
};

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('PaywayClient.generateQr', () => {
  it('signs the fields in the order PayWay documents', async () => {
    reply(qrBody);

    const result = await client.generateQr(qrRequest);

    const { url, body } = sentRequest();
    const callback = Buffer.from('https://shop.test/callback').toString('base64');
    expect(url).toBe('https://payway.test/api/payment-gateway/v1/payments/generate-qr');
    expect(body.callback_url).toBe(callback);
    expect(body.hash).toBe(
      signPayway(
        [
          `${String(body.req_time)}merchantTRX11.5purchaseabapay_khqr${callback}USD15template3_color`,
        ],
        'secret',
      ),
    );
    expect(result).toEqual({
      qrString: '000201',
      qrImage: 'data:image/png;base64,AAAA',
      deeplink: 'abamobilebank://x',
      appStoreUrl: 'https://app',
      playStoreUrl: 'https://play',
    });
  });

  it('reports the PayWay code when the request is rejected', async () => {
    reply({ status: { code: '1', message: 'Wrong Hash.', trace_id: 't1' } }, 403);

    const error = await client.generateQr(qrRequest).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaywayRejectedError);
    expect(error).toMatchObject({ paywayCode: '1', paywayMessage: 'Wrong Hash.', traceId: 't1' });
  });

  it('rejects a success response that has no QR', async () => {
    reply({ status: { code: '0', message: 'Success.' } });
    await expect(client.generateQr(qrRequest)).rejects.toBeInstanceOf(PaywayUnavailableError);
  });
});

describe('PaywayClient.checkTransaction', () => {
  it('returns the verified transaction', async () => {
    reply({
      data: {
        payment_status: 'APPROVED',
        original_amount: 1.5,
        payment_amount: 1.5,
        payment_currency: 'USD',
        refund_amount: 0,
        apv: '753786',
      },
      status: { code: '00', message: 'Success!' },
    });

    expect(await client.checkTransaction('TRX1')).toEqual({
      status: 'APPROVED',
      originalAmount: 1.5,
      paidAmount: 1.5,
      paidCurrency: 'USD',
      refundedAmount: 0,
      approvalCode: '753786',
    });
    const { body } = sentRequest();
    expect(body.hash).toBe(signPayway([`${String(body.req_time)}merchantTRX1`], 'secret'));
  });

  it('refuses a payment status it does not know', async () => {
    reply({ data: { payment_status: 'WEIRD', original_amount: 1 }, status: { code: '00' } });
    await expect(client.checkTransaction('TRX1')).rejects.toBeInstanceOf(PaywayUnavailableError);
  });
});

describe('PaywayClient.closeTransaction', () => {
  it('maps a network failure to PaywayUnavailableError', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(client.closeTransaction('TRX1')).rejects.toBeInstanceOf(PaywayUnavailableError);
  });

  it('maps a non-JSON response to PaywayUnavailableError', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(client.closeTransaction('TRX1')).rejects.toBeInstanceOf(PaywayUnavailableError);
  });
});

describe('PaywayClient.getTransactionDetails', () => {
  const data = {
    transaction_id: 'TRX1',
    transaction_date: '2026-12-15 10:00:00',
    payment_status: 'APPROVED',
    original_amount: 10,
    original_currency: 'USD',
  };
  const status = { code: '00', message: 'Success!' };

  it.each([undefined, '', '4.00 USD'])('never reads %j as "nothing refunded"', async (value) => {
    const transaction = { ...data, refund_amount: value };
    reply({ data: transaction, status });
    await expect(client.getTransactionDetails('TRX1')).rejects.toThrow(PaywayUnavailableError);
    reply({ data: [transaction], status });
    await expect(client.listPaidTransactions('2026-12-15', '2026-12-15')).rejects.toThrow(
      PaywayUnavailableError,
    );
  });

  it('reads the real total', async () => {
    reply({ data: { ...data, refund_amount: 4 }, status });
    expect(await client.getTransactionDetails('TRX1')).toMatchObject({ refundedAmount: 4 });
  });
});

describe('PaywayClient.listPaidTransactions', () => {
  const page = (...ids: string[]) => ({
    data: ids.map((id) => ({
      transaction_id: id,
      transaction_date: '2026-12-15 10:00:00',
      payment_status: 'APPROVED',
      original_amount: 10,
      original_currency: 'USD',
      refund_amount: 0,
    })),
    status: { code: '00', message: 'Success!' },
  });
  const list = async () =>
    (await client.listPaidTransactions('2026-12-15', '2026-12-15')).map(({ tranId }) => tranId);

  it('reads until an empty page, even when PayWay sends smaller pages than asked', async () => {
    reply(page('A', 'B'));
    reply(page('C'));
    reply(page());
    expect(await list()).toEqual(['A', 'B', 'C']);
  });

  it('stops when PayWay keeps sending the same page', async () => {
    reply(page('A'));
    reply(page('A'));
    expect(await list()).toEqual(['A']);
  });
});
