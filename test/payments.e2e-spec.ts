import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FakePayway } from './fake-payway.js';
import { TestApp } from './test-app.js';

const validPayment = { order_id: 'ORDER-1', amount: 1.5, currency: 'USD' };

let testApp: TestApp;
let payway: FakePayway;

const post = (path: string, body?: object) => testApp.post(path, body);
const get = (path: string) => testApp.get(path);
const callback = (body: object) => testApp.callback(body);

const createPayment = async (overrides: object = {}): Promise<string> => {
  const response = await post('/payment/qr', { ...validPayment, ...overrides }).expect(201);
  return response.body.data.tran_id as string;
};

beforeAll(async () => {
  testApp = await TestApp.start();
  payway = testApp.payway;
});
beforeEach(() => testApp.clear());
afterAll(() => testApp?.stop());

describe('creating a QR payment', () => {
  it('returns the QR and stores a pending payment', async () => {
    const response = await post('/payment/qr', validPayment).expect(201);

    const { data } = response.body;
    expect(data).toMatchObject({
      order_id: 'ORDER-1',
      amount: 1.5,
      payment_option: 'abapay_khqr',
      status: 'PENDING',
      qr_string: `QR-${data.tran_id}`,
      qr_image: 'data:image/png;base64,AAAA',
    });
    expect(data.tran_id).toHaveLength(20);
    const stored = await get(`/payment/${data.tran_id}`).expect(200);
    expect(stored.body.data).toMatchObject({ status: 'PENDING', amount: 1.5 });
  });

  it('accepts whole KHR amounts', async () => {
    const tranId = await createPayment({ amount: 5000, currency: 'KHR' });
    expect(payway.transactions.get(tranId)).toMatchObject({ amount: 5000, currency: 'KHR' });
  });

  it.each([
    ['a negative amount', { amount: -1 }],
    ['too many decimals', { amount: 1.005 }],
    ['WeChat in KHR', { amount: 5000, currency: 'KHR', payment_option: 'wechat' }],
    ['an unknown currency', { currency: 'THB' }],
    ['a text amount', { amount: '1.5' }],
    ['a lifetime under 3 minutes', { lifetime_minutes: 1 }],
    ['an unknown field', { status: 'APPROVED' }],
  ])('refuses %s', async (_name, overrides) => {
    const response = await post('/payment/qr', { ...validPayment, ...overrides }).expect(400);
    expect(response.body).toMatchObject({ statusCode: 400, error: 'BAD_REQUEST' });
  });

  it('marks the payment FAILED when PayWay refuses it', async () => {
    payway.failNextWith = { code: '12', message: 'Payment currency is not allowed.' };

    const response = await post('/payment/qr', validPayment).expect(502);

    expect(response.body).toEqual({
      statusCode: 502,
      error: 'PAYWAY_12',
      message: 'Payment currency is not allowed.',
    });
    const rows = await testApp.sql('SELECT status FROM payments');
    expect(rows).toEqual([{ status: 'FAILED' }]);
  });
});

describe('PayWay callback', () => {
  it('approves the payment once PayWay confirms it', async () => {
    const tranId = await createPayment();
    payway.setStatus(tranId, 'APPROVED');

    await callback({ tran_id: tranId, apv: '753786', status: '0', payer_account: 'x' }).expect(200);

    const { body } = await get(`/payment/${tranId}`);
    expect(body.data).toMatchObject({
      status: 'APPROVED',
      approval_code: '753786',
      paid_amount: 1.5,
      paid_currency: 'USD',
    });
  });

  it('ignores a forged success while PayWay still says pending', async () => {
    const tranId = await createPayment();

    await callback({ tran_id: tranId, status: '0', payment_amount: 1.5 }).expect(200);

    const { body } = await get(`/payment/${tranId}`);
    expect(body.data.status).toBe('PENDING');
  });

  it('refuses an approval for a different amount', async () => {
    const tranId = await createPayment();
    payway.transactions.set(tranId, { amount: 0.01, currency: 'USD', status: 'APPROVED', refunded: 0 });

    await callback({ tran_id: tranId }).expect(502);

    const { body } = await get(`/payment/${tranId}`);
    expect(body.data.status).toBe('PENDING');
  });

  it('handles the same callback twice', async () => {
    const tranId = await createPayment();
    payway.setStatus(tranId, 'APPROVED');
    await Promise.all([
      callback({ tran_id: tranId }).expect(200),
      callback({ tran_id: tranId }).expect(200),
    ]);
  });

  it('answers 404 for an unknown transaction and 400 without one', async () => {
    await callback({ tran_id: 'UNKNOWN' }).expect(404);
    await callback({}).expect(400);
    await callback({ tran_id: { $ne: 1 } }).expect(400);
  });
});

describe('checking and closing', () => {
  it('updates the payment on request, without a callback', async () => {
    const tranId = await createPayment();
    payway.setStatus(tranId, 'APPROVED');
    const response = await post(`/payment/${tranId}/check`).expect(200);
    expect(response.body.data.status).toBe('APPROVED');
  });

  it('never moves a refunded payment back to approved', async () => {
    const tranId = await createPayment();
    payway.setStatus(tranId, 'REFUNDED');
    await post(`/payment/${tranId}/check`).expect(200);
    payway.setStatus(tranId, 'APPROVED');
    const response = await post(`/payment/${tranId}/check`).expect(200);
    expect(response.body.data.status).toBe('REFUNDED');
  });

  it('cancels a pending payment once', async () => {
    const tranId = await createPayment();
    const response = await post(`/payment/${tranId}/close`).expect(200);
    expect(response.body.data.status).toBe('CANCELLED');
    await post(`/payment/${tranId}/close`).expect(409);
  });

  it('recovers when PayWay already closed the payment but we missed the answer', async () => {
    const tranId = await createPayment();
    payway.setStatus(tranId, 'CANCELLED');
    const response = await post(`/payment/${tranId}/close`).expect(200);
    expect(response.body.data.status).toBe('CANCELLED');
  });

  it('reports APPROVED when the customer paid just before the close', async () => {
    const tranId = await createPayment();
    payway.setStatus(tranId, 'APPROVED');
    const response = await post(`/payment/${tranId}/close`).expect(200);
    expect(response.body.data.status).toBe('APPROVED');
  });
});

describe('access', () => {
  it('requires the API key on payment routes', async () => {
    const server = testApp.app.getHttpServer();
    await request(server).post('/api/v1/payment/qr').send(validPayment).expect(401);
    await request(server).get('/api/v1/payment/X').set('x-api-key', 'wrong').expect(401);
  });

  it('serves the OpenAPI document', async () => {
    const response = await request(testApp.app.getHttpServer()).get('/docs/openapi.json').expect(200);
    expect(Object.keys(response.body.paths).sort()).toEqual([
      '/api/v1/auth/forgot-password',
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
      '/api/v1/auth/me',
      '/api/v1/auth/register',
      '/api/v1/auth/reset-password',
      '/api/v1/auth/verify-email',
      '/api/v1/me/payments/{tran_id}',
      '/api/v1/me/top-ups',
      '/api/v1/me/wallets',
      '/api/v1/me/wallets/entries',
      '/api/v1/payment/qr',
      '/api/v1/payment/{tran_id}',
      '/api/v1/payment/{tran_id}/check',
      '/api/v1/payment/{tran_id}/close',
      '/api/v1/payment/{tran_id}/refunds',
      '/api/v1/payway/callback',
      '/api/v1/reconciliation/issues',
      '/api/v1/reconciliation/issues/{uid}/resolve',
      '/api/v1/reconciliation/runs',
      '/api/v1/wallet/{user_uid}',
      '/api/v1/wallet/{user_uid}/entries',
      '/api/v1/wallet/{user_uid}/spend',
      '/api/v1/wallet/{user_uid}/top-ups',
    ]);
  });
});
