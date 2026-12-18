import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BackgroundTasks } from '../src/common/background-tasks.js';
import { cambodianDay } from '../src/reconciliation/days.js';
import { ReconciliationService } from '../src/reconciliation/reconciliation.service.js';
import { TestApp } from './test-app.js';

let testApp: TestApp;
let userUid: string;

beforeAll(async () => {
  testApp = await TestApp.start();
});
beforeEach(async () => {
  await testApp.clear();
  testApp.payway.transactions.clear();
  testApp.payway.listRequests = 0;
  userUid = await testApp.createUser('dara@shop.test');
});
afterAll(() => testApp?.stop());

const DAY_MS = 86_400_000;
const yesterday = () => cambodianDay(new Date(), -1);

const startTopUp = async (amount: number): Promise<string> => {
  const { body } = await testApp
    .post(`/wallet/${userUid}/top-ups`, { amount, currency: 'USD' })
    .expect(201);
  return body.data.tran_id as string;
};
const topUp = async (amount: number): Promise<string> => {
  const tranId = await startTopUp(amount);
  testApp.payway.setStatus(tranId, 'APPROVED');
  await testApp.callback({ tran_id: tranId }).expect(200);
  return tranId;
};
/** Moves everything so far into the past, here and at PayWay. */
const age = async (days: number): Promise<void> => {
  for (const [tranId, transaction] of testApp.payway.transactions) {
    const createdAt = new Date((transaction.createdAt ?? new Date()).getTime() - days * DAY_MS);
    testApp.payway.transactions.set(tranId, { ...transaction, createdAt });
  }
  for (const table of ['payments', 'refunds']) {
    await testApp.sql(
      `UPDATE ${table} SET created_at = created_at - $1::int * interval '1 day',
                           updated_at = updated_at - $1::int * interval '1 day'`,
      [days],
    );
  }
};
const run = async () => {
  await testApp.post('/reconciliation/runs').expect(202);
  await testApp.app.get(BackgroundTasks).whenIdle();
  const { body } = await testApp.get('/reconciliation/runs').expect(200);
  return body.data[0];
};
const issues = async (): Promise<{ uid: string; type: string; subject: string; detail: string }[]> =>
  (await testApp.get('/reconciliation/issues').expect(200)).body.data;
const balance = async (): Promise<number> =>
  (await testApp.get(`/wallet/${userUid}`).expect(200)).body.data[0].balance as number;

describe('daily comparison with PayWay', () => {
  it('reports equal totals per day when everything matches', async () => {
    const tranId = await topUp(10);
    await topUp(5);
    await testApp.post(`/payment/${tranId}/refunds`, { amount: 4, reference: 'R-1' }).expect(201);
    await age(2);

    const result = await run();

    expect(result).toMatchObject({ report_date: yesterday(), status: 'COMPLETED', recovered: 0 });
    const side = { count: 2, amount: 15, refunded: 4 };
    expect(result.days).toEqual([
      { date: cambodianDay(new Date(), -2), currency: 'USD', payway: side, ours: side },
    ]);
    expect(await issues()).toEqual([]);
    expect(testApp.outbox).toEqual([]);
  });

  it('credits a payment that every callback and check missed, once', async () => {
    await topUp(1);
    const tranId = await startTopUp(10);
    testApp.payway.setStatus(tranId, 'APPROVED');
    await age(20);

    expect(await run()).toMatchObject({ status: 'COMPLETED', recovered: 1 });
    expect(await balance()).toBe(11);
    expect(await run()).toMatchObject({ recovered: 0 });
    expect(await balance()).toBe(11);
    expect(await issues()).toEqual([]);
  });

  it('credits the rest when a missed payment was partly refunded in the portal', async () => {
    const tranId = await startTopUp(10);
    testApp.payway.refundOutside(tranId, 4);
    await age(5);
    expect(await run()).toMatchObject({ recovered: 1, new_issues: 0 });
    expect(await balance()).toBe(6);
    expect(await issues()).toEqual([]);
  });

  it('notices a top-up that never reached the wallet', async () => {
    const tranId = await startTopUp(10);
    testApp.payway.setStatus(tranId, 'APPROVED');
    await testApp.sql(`UPDATE payments SET status = 'APPROVED'`);
    await age(2);
    await run();
    expect(await issues()).toMatchObject([{ type: 'REFUND_MISMATCH', subject: tranId }]);
  });

  it('opens issues without moving money, and tells verified admins once', async () => {
    await testApp.signIn('admin@shop.test', 'ADMIN');
    const refunded = await topUp(10);
    testApp.payway.refundOutside(refunded, 4);
    const missing = await topUp(5);
    testApp.payway.transactions.delete(missing);
    testApp.payway.transactions.set('UNKNOWN1', {
      amount: 3, currency: 'USD', status: 'APPROVED', refunded: 0,
    });
    await age(25);

    expect(await run()).toMatchObject({ new_issues: 3 });

    const found = (await issues()).map(({ type, subject }) => [type, subject]);
    expect(found.sort()).toEqual([
      ['MISSING_AT_PAYWAY', missing],
      ['REFUND_MISMATCH', refunded],
      ['UNKNOWN_PAYMENT', 'UNKNOWN1'],
    ]);
    expect(await balance()).toBe(15);
    expect(testApp.outbox.map(({ to }) => to)).toEqual(['admin@shop.test']);

    expect(await run()).toMatchObject({ new_issues: 0 });
    expect(await issues()).toHaveLength(3);
    expect(testApp.outbox).toHaveLength(1);
  });

  it('finds a wallet whose balance does not match its ledger', async () => {
    await topUp(10);
    await age(2);
    await testApp.sql('UPDATE wallets SET balance = 99');
    await run();
    expect(await issues()).toMatchObject([{ type: 'LEDGER_MISMATCH' }]);
  });

  it('reads every page', async () => {
    for (let i = 0; i < 1001; i++) {
      testApp.payway.transactions.set(`X${i}`, {
        amount: 1, currency: 'USD', status: 'APPROVED', refunded: 0,
        createdAt: new Date(Date.now() - 2 * DAY_MS),
      });
    }
    expect(await run()).toMatchObject({ new_issues: 1001 });
  });

  it('leaves today for the next report', async () => {
    testApp.payway.transactions.set('TODAY', {
      amount: 1, currency: 'USD', status: 'APPROVED', refunded: 0,
    });
    expect(await run()).toMatchObject({ new_issues: 0, days: [] });
  });
});

describe('issues', () => {
  it('stay resolved until the numbers change', async () => {
    const tranId = await topUp(10);
    testApp.payway.refundOutside(tranId, 4);
    await age(2);
    await run();
    const [issue] = await issues();

    await testApp.post(`/reconciliation/issues/${issue!.uid}/resolve`, {}).expect(400);
    const resolve = () =>
      testApp.post(`/reconciliation/issues/${issue!.uid}/resolve`, {
        note: 'Charged the wallet',
        detail: issue!.detail,
      });
    await testApp
      .post(`/reconciliation/issues/${issue!.uid}/resolve`, { note: '  ', detail: issue!.detail })
      .expect(400);
    // The numbers are not the ones the admin looked at.
    await testApp
      .post(`/reconciliation/issues/${issue!.uid}/resolve`, { note: 'ok', detail: 'older' })
      .expect(409);
    await resolve().expect(200);
    await resolve().expect(409);
    await run();
    expect(await issues()).toEqual([]);
    const all = await testApp.get('/reconciliation/issues?include_resolved=true').expect(200);
    expect(all.body.data).toMatchObject([{ note: 'Charged the wallet' }]);

    testApp.payway.refundOutside(tranId, 1);
    expect(await run()).toMatchObject({ new_issues: 1 });
    expect(await issues()).toHaveLength(1);
  });

  it('answers 404 for an unknown one', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    await testApp.post(`/reconciliation/issues/${id}/resolve`, { note: 'x', detail: 'x' }).expect(404);
  });
});

describe('schedule', () => {
  const daily = () => testApp.app.get(ReconciliationService).runDaily();

  it('runs once a day, however many servers try', async () => {
    await Promise.all([daily(), daily(), daily()]);
    await daily();
    expect(testApp.payway.listRequests).toBe(11);
  });

  it('records a failure and tries again an hour later', async () => {
    testApp.payway.failNextWith = { code: '11', message: 'Internal server error' };
    await daily();
    const status = async () =>
      (await testApp.get('/reconciliation/runs').expect(200)).body.data[0].status;
    expect(await status()).toBe('FAILED');
    await daily();
    expect(await status()).toBe('FAILED');
    await testApp.sql(`UPDATE reconciliation_runs SET started_at = now() - interval '61 minutes'`);
    await daily();
    expect(await status()).toBe('COMPLETED');
  });

  it('keeps what the other days found when one request fails, also after a retry', async () => {
    const tranId = await startTopUp(10);
    testApp.payway.setStatus(tranId, 'APPROVED');
    testApp.payway.transactions.set('UNKNOWN1', {
      amount: 3, currency: 'USD', status: 'APPROVED', refunded: 0,
    });
    await age(2);
    testApp.payway.failNextWith = { code: '11', message: 'Internal server error' };
    const result = async () =>
      (await testApp.get('/reconciliation/runs').expect(200)).body.data[0];

    await daily();
    expect(await result()).toMatchObject({ status: 'FAILED', recovered: 1, new_issues: 1 });
    expect(await balance()).toBe(10);
    await testApp.sql(`UPDATE reconciliation_runs SET started_at = now() - interval '61 minutes'`);
    await daily();
    expect(await result()).toMatchObject({ status: 'COMPLETED', recovered: 1, new_issues: 1 });
  });

  it('is for admins only', async () => {
    const user = await testApp.signIn('user@shop.test');
    await user.get('/reconciliation/runs').expect(403);
    await user.post('/reconciliation/runs').expect(403);
    await user.get('/reconciliation/issues').expect(403);
  });
});
