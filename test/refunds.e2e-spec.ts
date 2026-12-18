import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PendingPaymentsJob } from '../src/payments/pending-payments.job.js';
import { TestApp } from './test-app.js';

let testApp: TestApp;
let userUid: string;

beforeAll(async () => {
  testApp = await TestApp.start();
});
beforeEach(async () => {
  await testApp.clear();
  testApp.payway.refundRequests = [];
  userUid = await testApp.createUser('dara@shop.test');
});
afterAll(() => testApp?.stop());

const pay = async (tranId: string): Promise<string> => {
  testApp.payway.setStatus(tranId, 'APPROVED');
  await testApp.callback({ tran_id: tranId }).expect(200);
  return tranId;
};
const topUp = async (amount: number): Promise<string> => {
  const { body } = await testApp
    .post(`/wallet/${userUid}/top-ups`, { amount, currency: 'USD' })
    .expect(201);
  return pay(body.data.tran_id as string);
};
const order = async (amount: number): Promise<string> => {
  const { body } = await testApp
    .post('/payment/qr', { order_id: 'ORDER-1', amount, currency: 'USD' })
    .expect(201);
  return pay(body.data.tran_id as string);
};
const refund = (tranId: string, amount: number, reference = 'R-1') =>
  testApp.post(`/payment/${tranId}/refunds`, { amount, reference });
const spend = (amount: number, reference = 'P-1') =>
  testApp.post(`/wallet/${userUid}/spend`, { amount, currency: 'USD', reference });

const balance = async (): Promise<number> => {
  const { body } = await testApp.get(`/wallet/${userUid}`).expect(200);
  return body.data[0].balance as number;
};
const payment = async (tranId: string) =>
  (await testApp.get(`/payment/${tranId}`).expect(200)).body.data;
const refunds = async (tranId: string) =>
  (await testApp.get(`/payment/${tranId}/refunds`).expect(200)).body.data as {
    status: string;
    amount: number;
  }[];
const entryTypes = async (): Promise<string[]> =>
  (await testApp.sql<{ type: string }>('SELECT type FROM wallet_entries ORDER BY id')).map(
    (entry) => entry.type,
  );
/** Runs the background job as if this many hours had gone by since the refund. */
const runJobAfter = async (hours: number): Promise<void> => {
  await testApp.sql(
    `UPDATE refunds SET created_at = created_at - $1::float * interval '1 hour', last_checked_at = NULL`,
    [hours],
  );
  await testApp.app.get(PendingPaymentsJob).runOnce();
};

describe('refunding a top-up', () => {
  it('takes the money out of the wallet and returns it through PayWay', async () => {
    const tranId = await topUp(10);

    const { body } = await refund(tranId, 4).expect(201);

    expect(body.data).toMatchObject({ tran_id: tranId, amount: 4, status: 'SUCCEEDED', reference: 'R-1' });
    expect(await balance()).toBe(6);
    expect(await entryTypes()).toEqual(['TOPUP', 'REFUND']);
    expect(await payment(tranId)).toMatchObject({ status: 'REFUNDED', refunded_amount: 4 });
    expect(testApp.payway.transactions.get(tranId)!.refunded).toBe(4);
  });

  it('refuses when the customer already spent the money, without asking PayWay', async () => {
    const tranId = await topUp(10);
    await spend(7).expect(200);

    await refund(tranId, 4).expect(422);

    expect(testApp.payway.refundRequests).toEqual([]);
    expect(await balance()).toBe(3);
    await refund(tranId, 3).expect(201);
    expect(await balance()).toBe(0);
  });

  it('never lets a purchase and a refund use the same money', async () => {
    const tranId = await topUp(10);
    const results = await Promise.all([
      refund(tranId, 10),
      ...Array.from({ length: 5 }, (_, i) => spend(10, `P-${i}`)),
    ]);
    const ok = results.filter((result) => result.status < 300);
    expect(ok).toHaveLength(1);
    expect(await balance()).toBe(0);
  });

  it.each(['PTL181', 'PTL36'])('puts the money back when PayWay refuses (%s)', async (code) => {
    const tranId = await topUp(10);
    testApp.payway.failRefundWith = { code, message: 'Not possible' };

    const { body } = await refund(tranId, 4).expect(201);

    expect(body.data).toMatchObject({
      status: 'FAILED',
      failure_code: code,
      failure_message: 'Not possible',
    });
    expect(await balance()).toBe(10);
    expect(await entryTypes()).toEqual(['TOPUP', 'REFUND', 'REVERSAL']);
    expect((await payment(tranId)).status).toBe('APPROVED');
    await refund(tranId, 4, 'R-2').expect(201);
    expect(await balance()).toBe(6);
  });

  it('credits what is left of a missed top-up that was partly refunded in the portal', async () => {
    await topUp(10);
    const { body } = await testApp
      .post(`/wallet/${userUid}/top-ups`, { amount: 5, currency: 'USD' })
      .expect(201);
    const tranId = body.data.tran_id as string;
    testApp.payway.refundOutside(tranId, 1);
    await testApp.callback({ tran_id: tranId }).expect(200);

    expect(await balance()).toBe(14);
    await testApp.callback({ tran_id: tranId }).expect(200);
    expect(await balance()).toBe(14);
    await refund(tranId, 2).expect(201);
    expect(await balance()).toBe(12);
  });
});

describe('repeating a refund', () => {
  it('sends it once for the same reference, even in parallel', async () => {
    const tranId = await topUp(10);
    const results = await Promise.all(Array.from({ length: 5 }, () => refund(tranId, 4)));
    expect(results.every(({ status }) => status === 201)).toBe(true);
    expect(new Set(results.map(({ body }) => body.data.uid)).size).toBe(1);
    expect(testApp.payway.refundRequests).toEqual([4]);
    expect(await balance()).toBe(6);
  });

  it('refuses the same reference with another amount', async () => {
    const tranId = await topUp(10);
    await refund(tranId, 4).expect(201);
    await refund(tranId, 5).expect(409);
  });

  it('allows several partial refunds, up to the amount paid', async () => {
    const tranId = await order(10);
    await refund(tranId, 4, 'R-1').expect(201);
    await refund(tranId, 5.99, 'R-2').expect(201);
    await refund(tranId, 0.02, 'R-3').expect(409);
    await refund(tranId, 0.01, 'R-4').expect(201);
    expect(await payment(tranId)).toMatchObject({ refunded_amount: 10 });
    expect((await refunds(tranId)).map(({ amount }) => amount)).toEqual([4, 5.99, 0.01]);
  });

  it('counts refunds made in the PayWay portal', async () => {
    const tranId = await order(10);
    testApp.payway.refundOutside(tranId, 8);
    await refund(tranId, 3).expect(409);
    expect(testApp.payway.refundRequests).toEqual([]);
  });
});

describe('when PayWay does not answer', () => {
  it.each(['before', 'after'] as const)('keeps the money held (cut off %s it ran)', async (when) => {
    const tranId = await topUp(10);
    testApp.payway.dropRefund = when;
    const { body } = await refund(tranId, 4).expect(201);
    expect(body.data.status).toBe('PROCESSING');
    expect(await balance()).toBe(6);

    // Nothing is sent again, neither for the same reference nor for a new one.
    await refund(tranId, 4).expect(201);
    await refund(tranId, 4, 'R-2').expect(409);
    expect(testApp.payway.refundRequests).toEqual([4]);
  });

  it('finishes the refund once PayWay shows it', async () => {
    const tranId = await topUp(10);
    testApp.payway.dropRefund = 'after';
    await refund(tranId, 4).expect(201);

    await runJobAfter(0.1);

    expect(await refunds(tranId)).toMatchObject([{ status: 'SUCCEEDED' }]);
    expect(await payment(tranId)).toMatchObject({ status: 'REFUNDED', refunded_amount: 4 });
    expect(await balance()).toBe(6);
  });

  it('returns the money only after PayWay showed no refund for a day', async () => {
    const tranId = await topUp(10);
    testApp.payway.dropRefund = 'before';
    await refund(tranId, 4).expect(201);

    await runJobAfter(23);
    expect(await balance()).toBe(6);
    await runJobAfter(2);

    expect(await refunds(tranId)).toMatchObject([{ status: 'FAILED' }]);
    expect(await balance()).toBe(10);
    await runJobAfter(2);
    expect(await balance()).toBe(10);
  });

  it('leaves it for a person when the PayWay total does not add up', async () => {
    const tranId = await topUp(10);
    testApp.payway.dropRefund = 'before';
    await refund(tranId, 4).expect(201);
    testApp.payway.refundOutside(tranId, 1);
    await runJobAfter(48);
    expect(await refunds(tranId)).toMatchObject([{ status: 'PROCESSING' }]);
    expect(await balance()).toBe(6);
  });

  it('treats an unclear error code as unknown, not as refused', async () => {
    const tranId = await topUp(10);
    testApp.payway.failRefundWith = { code: 'PTL58', message: 'Fail to refund' };
    const { body } = await refund(tranId, 4).expect(201);
    expect(body.data.status).toBe('PROCESSING');
    expect(await balance()).toBe(6);
  });
});

describe('rules', () => {
  it('refuses unpaid, unknown and old payments', async () => {
    const { body } = await testApp
      .post('/payment/qr', { order_id: 'ORDER-1', amount: 5, currency: 'USD' })
      .expect(201);
    await refund(body.data.tran_id as string, 1).expect(409);
    await refund('UNKNOWN', 1).expect(404);

    const tranId = await order(5);
    await testApp.sql(`UPDATE payments SET created_at = now() - interval '31 days'`);
    await refund(tranId, 1).expect(409);
    expect(testApp.payway.refundRequests).toEqual([]);
  });

  it('refuses invalid amounts and references', async () => {
    const tranId = await order(5);
    for (const amount of [0, -1, 0.001]) await refund(tranId, amount).expect(400);
    await refund(tranId, 1, 'has spaces').expect(400);
  });

  it('is for admins only, and records who did it', async () => {
    const tranId = await order(5);
    const user = await testApp.signIn('user@shop.test');
    const admin = await testApp.signIn('admin@shop.test', 'ADMIN');
    const body = { amount: 1, reference: 'R-1', reason: 'Wrong item' };
    await user.post(`/payment/${tranId}/refunds`, body).expect(403);
    await user.get(`/payment/${tranId}/refunds`).expect(403);
    const response = await admin.post(`/payment/${tranId}/refunds`, body).expect(201);
    expect(response.body.data).toMatchObject({ requester_uid: admin.userUid, reason: 'Wrong item' });
  });

  it('answers 503 until the RSA key is set', async () => {
    const tranId = await order(5);
    const unset = await TestApp.start({ PAYWAY_RSA_PUBLIC_KEY: '' });
    try {
      const response = await unset.post(`/payment/${tranId}/refunds`, {
        amount: 1,
        reference: 'R-1',
      });
      expect(response.status).toBe(503);
    } finally {
      await unset.stop();
    }
  });
});
