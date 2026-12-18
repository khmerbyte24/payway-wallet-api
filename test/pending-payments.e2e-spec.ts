import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PendingPaymentsJob } from '../src/payments/pending-payments.job.js';
import { TestApp } from './test-app.js';

let testApp: TestApp;
let job: PendingPaymentsJob;
let userUid: string;

beforeAll(async () => {
  testApp = await TestApp.start();
  job = testApp.app.get(PendingPaymentsJob);
});
beforeEach(async () => {
  await testApp.clear();
  testApp.payway.checked = [];
  userUid = await testApp.createUser('user@shop.test');
});
afterAll(() => testApp?.stop());

/** Creates a 15-minute top-up, then moves it into the past. */
const topUpFrom = async (minutesAgo: number): Promise<string> => {
  const { body } = await testApp
    .post(`/wallet/${userUid}/top-ups`, { amount: 10, currency: 'USD' })
    .expect(201);
  const tranId = body.data.tran_id as string;
  await testApp.sql(
    `UPDATE payments SET created_at = created_at - $2::int * interval '1 minute',
                         expires_at = expires_at - $2::int * interval '1 minute'
     WHERE tran_id = $1`,
    [tranId, minutesAgo],
  );
  return tranId;
};

const statusOf = async (tranId: string): Promise<string> =>
  (await testApp.get(`/payment/${tranId}`).expect(200)).body.data.status;

const balance = async (): Promise<number> =>
  (await testApp.get(`/wallet/${userUid}`).expect(200)).body.data[0].balance;

describe('pending payments job', () => {
  it('credits a top-up whose callback never arrived', async () => {
    const tranId = await topUpFrom(5);
    testApp.payway.setStatus(tranId, 'APPROVED');

    await job.runOnce();

    expect(await statusOf(tranId)).toBe('APPROVED');
    expect(await balance()).toBe(10);
  });

  it('gives the callback a minute before asking PayWay', async () => {
    await topUpFrom(0);
    await job.runOnce();
    expect(testApp.payway.checked).toEqual([]);
  });

  it('keeps an unpaid payment pending while its QR can still be paid', async () => {
    const tranId = await topUpFrom(14);
    await job.runOnce();
    expect(testApp.payway.checked).toEqual([tranId]);
    expect(await statusOf(tranId)).toBe('PENDING');
  });

  it('waits a while after the expiry, then marks the payment EXPIRED', async () => {
    const justExpired = await topUpFrom(16);
    const longExpired = await topUpFrom(30);
    await job.runOnce();
    expect(await statusOf(justExpired)).toBe('PENDING');
    expect(await statusOf(longExpired)).toBe('EXPIRED');
  });

  it('credits a payment made just before the expiry instead of expiring it', async () => {
    const tranId = await topUpFrom(30);
    testApp.payway.setStatus(tranId, 'APPROVED');
    await job.runOnce();
    expect(await statusOf(tranId)).toBe('APPROVED');
    expect(await balance()).toBe(10);
  });

  it('still credits an EXPIRED payment if PayWay later confirms it', async () => {
    const tranId = await topUpFrom(30);
    await job.runOnce();
    testApp.payway.setStatus(tranId, 'APPROVED');
    await testApp.callback({ tran_id: tranId }).expect(200);
    expect(await statusOf(tranId)).toBe('APPROVED');
    expect(await balance()).toBe(10);
  });

  it('keeps asking about an EXPIRED payment for 2 days, every 4 hours', async () => {
    const tranId = await topUpFrom(30);
    await job.runOnce();
    expect(await statusOf(tranId)).toBe('EXPIRED');
    await job.runOnce();
    expect(testApp.payway.checked).toHaveLength(1);

    testApp.payway.setStatus(tranId, 'APPROVED');
    await testApp.sql(`UPDATE payments SET last_checked_at = now() - interval '5 hours'`);
    await job.runOnce();
    expect(await statusOf(tranId)).toBe('APPROVED');
    expect(await balance()).toBe(10);
  });

  it('gives up on an EXPIRED payment after 2 days', async () => {
    await topUpFrom(3 * 24 * 60);
    await testApp.sql(`UPDATE payments SET status = 'EXPIRED'`);
    await job.runOnce();
    expect(testApp.payway.checked).toEqual([]);
  });

  it('does not expire a payment PayWay could not answer for, nor block the others', async () => {
    const broken = await topUpFrom(40);
    const paid = await topUpFrom(30);
    testApp.payway.transactions.delete(broken);
    testApp.payway.setStatus(paid, 'APPROVED');

    await job.runOnce();

    expect(await statusOf(broken)).toBe('PENDING');
    expect(await statusOf(paid)).toBe('APPROVED');
  });

  it('asks about each payment once when two servers run the job together', async () => {
    const tranIds = [await topUpFrom(5), await topUpFrom(5), await topUpFrom(5)];
    await Promise.all([job.runOnce(), job.runOnce()]);
    await job.runOnce();
    expect([...testApp.payway.checked].sort()).toEqual([...tranIds].sort());
  });

  it('skips payments older than the 7 days PayWay answers for', async () => {
    await topUpFrom(8 * 24 * 60);
    await job.runOnce();
    expect(testApp.payway.checked).toEqual([]);
  });
});
