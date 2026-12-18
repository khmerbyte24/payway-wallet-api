import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import khqr from 'bakong-khqr';
import { PendingPaymentsJob } from '../src/payments/pending-payments.job.js';
import { BackgroundTasks } from '../src/common/background-tasks.js';
import type { FakeBakong } from './fake-bakong.js';
import { TestApp } from './test-app.js';

const BAKONG = 'bakong_khqr';

let testApp: TestApp;
let bakong: FakeBakong;
let userUid: string;

beforeAll(async () => {
  testApp = await TestApp.start();
  bakong = testApp.bakong;
});
beforeEach(async () => {
  await testApp.clear();
  userUid = await testApp.createUser('sokha@shop.test');
});
afterAll(() => testApp?.stop());

interface CreatedTopUp {
  tranId: string;
  md5: string;
}

const startTopUp = async (amount = 10, currency = 'USD'): Promise<CreatedTopUp> => {
  const { body } = await testApp
    .post(`/wallet/${userUid}/top-ups`, { amount, currency, payment_option: BAKONG })
    .expect(201);
  const tranId = body.data.tran_id as string;
  const [row] = await testApp.sql<{ qr_md5: string }>(
    'SELECT qr_md5 FROM payments WHERE tran_id = $1',
    [tranId],
  );
  return { tranId, md5: row!.qr_md5 };
};

const check = (tranId: string) => testApp.post(`/payment/${tranId}/check`);

const balance = async (): Promise<number> =>
  (await testApp.get(`/wallet/${userUid}`).expect(200)).body.data[0].balance;

/** Moves a payment into the past, so that the job looks at it. */
const age = (tranId: string, minutes: number) =>
  testApp.sql(
    `UPDATE payments SET created_at = created_at - $2::int * interval '1 minute',
                         expires_at = expires_at - $2::int * interval '1 minute'
     WHERE tran_id = $1`,
    [tranId, minutes],
  );

describe('a Bakong KHQR top-up', () => {
  it('returns a KHQR for our account and stores it pending', async () => {
    const { body } = await testApp
      .post(`/wallet/${userUid}/top-ups`, { amount: 10, currency: 'USD', payment_option: BAKONG })
      .expect(201);

    const { data } = body;
    expect(data).toMatchObject({
      payment_option: BAKONG,
      status: 'PENDING',
      amount: 10,
      deeplink: null,
    });
    expect(khqr.BakongKHQR.verify(data.qr_string).isValid).toBe(true);
    expect(data.qr_string).toContain('shop@test');
    expect(data.qr_image).toMatch(/^data:image\/png;base64,/);
    expect(data).not.toHaveProperty('qr_md5');
    expect(testApp.payway.transactions.has(data.tran_id)).toBe(false);
  });

  it('stays pending until Bakong has the payment', async () => {
    const { tranId, md5 } = await startTopUp();

    const { body } = await check(tranId).expect(200);

    expect(body.data).toMatchObject({ status: 'PENDING', bakong_hash: null });
    expect(bakong.checked).toEqual([md5]);
    expect(await balance()).toBe(0);
  });

  it('credits the wallet once Bakong confirms the payment, once', async () => {
    const { tranId, md5 } = await startTopUp();
    bakong.pay(md5, { amount: 10, currency: 'USD', hash: 'abc123' });

    const { body } = await check(tranId).expect(200);
    await check(tranId).expect(200);

    expect(body.data).toMatchObject({ status: 'APPROVED', bakong_hash: 'abc123' });
    expect(await balance()).toBe(10);
  });

  it('accepts whole KHR amounts', async () => {
    const { tranId, md5 } = await startTopUp(5000, 'KHR');
    bakong.pay(md5, { amount: 5000, currency: 'KHR' });

    await check(tranId).expect(200);

    const { body } = await testApp.get(`/wallet/${userUid}`).expect(200);
    expect(body.data).toEqual([expect.objectContaining({ currency: 'KHR', balance: 5000 })]);
  });

  it.each([
    ['a different amount', { amount: 9.99, currency: 'USD' }],
    ['a different currency', { amount: 10, currency: 'KHR' }],
    ['another account', { amount: 10, currency: 'USD', toAccountId: 'thief@bank' }],
  ])('refuses %s and leaves the payment pending', async (_name, paid) => {
    const { tranId, md5 } = await startTopUp();
    bakong.pay(md5, paid);

    const { body } = await check(tranId).expect(502);

    expect(body).toMatchObject({ statusCode: 502, error: 'BAD_GATEWAY' });
    const [row] = await testApp.sql('SELECT status FROM payments WHERE tran_id = $1', [tranId]);
    expect(row).toEqual({ status: 'PENDING' });
    expect(await balance()).toBe(0);
  });

  it('keeps a payment that failed at Bakong pending, since the QR can still be paid', async () => {
    const { tranId, md5 } = await startTopUp();
    bakong.failed.add(md5);

    const { body } = await check(tranId).expect(200);

    expect(body.data.status).toBe('PENDING');
  });

  it('answers 502 BAKONG_UNAVAILABLE when Bakong refuses the token', async () => {
    const { tranId } = await startTopUp();
    bakong.isTokenRejected = true;

    const { body } = await check(tranId).expect(502);

    expect(body).toEqual({
      statusCode: 502,
      error: 'BAKONG_UNAVAILABLE',
      message: 'Bakong is unavailable, please try again',
    });
  });

  it('refuses amounts KHQR cannot carry', async () => {
    await testApp
      .post(`/wallet/${userUid}/top-ups`, { amount: 100.5, currency: 'KHR', payment_option: BAKONG })
      .expect(400);
    expect(await testApp.sql('SELECT tran_id FROM payments')).toEqual([]);
  });
});

describe('what Bakong cannot do', () => {
  it('cannot cancel a QR', async () => {
    const { tranId } = await startTopUp();

    const { body } = await testApp.post(`/payment/${tranId}/close`).expect(409);

    expect(body.message).toMatch(/cannot be cancelled/);
    expect(bakong.checked).toEqual([]);
  });

  it('cannot refund a payment', async () => {
    const { tranId, md5 } = await startTopUp();
    bakong.pay(md5, { amount: 10, currency: 'USD' });
    await check(tranId).expect(200);

    const { body } = await testApp
      .post(`/payment/${tranId}/refunds`, { amount: 10, reference: 'REFUND-1' })
      .expect(409);

    expect(body.message).toMatch(/no refund API/);
    expect(await balance()).toBe(10);
  });
});

describe('pending payments job with Bakong', () => {
  it('credits a paid Bakong top-up without anyone asking', async () => {
    const { tranId, md5 } = await startTopUp();
    await age(tranId, 5);
    bakong.pay(md5, { amount: 10, currency: 'USD' });

    await testApp.app.get(PendingPaymentsJob).runOnce();

    expect(await balance()).toBe(10);
  });

  it('expires an unpaid Bakong top-up whose QR ran out', async () => {
    const { tranId } = await startTopUp();
    await age(tranId, 30);

    await testApp.app.get(PendingPaymentsJob).runOnce();

    const [row] = await testApp.sql('SELECT status FROM payments WHERE tran_id = $1', [tranId]);
    expect(row).toEqual({ status: 'EXPIRED' });
  });
});

describe('daily comparison with PayWay', () => {
  it('does not look for Bakong payments at PayWay', async () => {
    const { tranId, md5 } = await startTopUp();
    bakong.pay(md5, { amount: 10, currency: 'USD' });
    await check(tranId).expect(200);
    await testApp.sql(
      `UPDATE payments SET created_at = created_at - interval '1 day',
                           updated_at = updated_at - interval '1 day'`,
    );

    await testApp.post('/reconciliation/runs').expect(202);
    await testApp.app.get(BackgroundTasks).whenIdle();

    const { body } = await testApp.get('/reconciliation/issues').expect(200);
    expect(body.data).toEqual([]);
  });
});

describe('when Bakong is not set up', () => {
  let offApp: TestApp;

  beforeAll(async () => {
    offApp = await TestApp.start({ BAKONG_ACCOUNT_ID: '' });
  });
  afterAll(() => offApp?.stop());

  it('answers 503 and keeps PayWay working', async () => {
    const uid = await offApp.createUser('vanna@shop.test');

    const { body } = await offApp
      .post(`/wallet/${uid}/top-ups`, { amount: 10, currency: 'USD', payment_option: BAKONG })
      .expect(503);
    await offApp.post(`/wallet/${uid}/top-ups`, { amount: 10, currency: 'USD' }).expect(201);

    expect(body.message).toMatch(/Bakong payments are off/);
    await offApp.clear();
  });
});
