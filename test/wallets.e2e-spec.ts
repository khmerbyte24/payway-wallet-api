import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestApp } from './test-app.js';

let testApp: TestApp;
let userUids: Record<string, string>;

beforeAll(async () => {
  testApp = await TestApp.start();
});
beforeEach(async () => {
  await testApp.clear();
  userUids = {
    'user-1': await testApp.createUser('user-1@shop.test'),
    'user-2': await testApp.createUser('user-2@shop.test'),
  };
});
afterAll(() => testApp?.stop());

const startTopUp = async (userUid: string, amount: number, currency = 'USD'): Promise<string> => {
  const response = await testApp
    .post(`/wallet/${userUids[userUid]}/top-ups`, { amount, currency })
    .expect(201);
  return response.body.data.tran_id as string;
};

const topUp = async (userUid: string, amount: number, currency = 'USD'): Promise<string> => {
  const tranId = await startTopUp(userUid, amount, currency);
  testApp.payway.setStatus(tranId, 'APPROVED');
  await testApp.callback({ tran_id: tranId }).expect(200);
  return tranId;
};

const spend = (userUid: string, amount: number, reference: string, currency = 'USD') =>
  testApp.post(`/wallet/${userUids[userUid]}/spend`, { amount, currency, reference });

const balances = async (userUid: string): Promise<Record<string, number>> => {
  const { body } = await testApp.get(`/wallet/${userUids[userUid]}`).expect(200);
  const wallets = body.data as { currency: string; balance: number }[];
  return Object.fromEntries(wallets.map((wallet) => [wallet.currency, wallet.balance]));
};

const expectLedgerMatchesBalances = async (): Promise<void> => {
  const wrong = await testApp.sql(`
    SELECT w.uid FROM wallets w LEFT JOIN wallet_entries e ON e.wallet_uid = w.uid
    GROUP BY w.uid HAVING w.balance <> COALESCE(SUM(e.amount), 0)
  `);
  expect(wrong).toEqual([]);
};

describe('topping up', () => {
  it('adds nothing until PayWay confirms the payment', async () => {
    const tranId = await startTopUp('user-1', 10);
    await testApp.callback({ tran_id: tranId, status: '0' }).expect(200);
    expect(await balances('user-1')).toEqual({ USD: 0 });
  });

  it('credits the wallet when the payment is approved', async () => {
    const tranId = await topUp('user-1', 10);

    expect(await balances('user-1')).toEqual({ USD: 10 });
    const { body } = await testApp.get(`/wallet/${userUids['user-1']}/entries?currency=USD`).expect(200);
    expect(body.data).toEqual([
      expect.objectContaining({ type: 'TOPUP', amount: 10, balance_after: 10, reference: tranId }),
    ]);
  });

  it('credits once when callbacks and checks arrive together', async () => {
    const tranId = await startTopUp('user-1', 10);
    testApp.payway.setStatus(tranId, 'APPROVED');

    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        i % 2 === 0
          ? testApp.callback({ tran_id: tranId }).expect(200)
          : testApp.post(`/payment/${tranId}/check`).expect(200),
      ),
    );

    expect(await balances('user-1')).toEqual({ USD: 10 });
    await expectLedgerMatchesBalances();
  });

  it('keeps every parallel top-up of one wallet', async () => {
    const tranIds = await Promise.all(Array.from({ length: 5 }, () => startTopUp('user-1', 0.1)));
    tranIds.forEach((tranId) => testApp.payway.setStatus(tranId, 'APPROVED'));
    await Promise.all(tranIds.map((tranId) => testApp.callback({ tran_id: tranId }).expect(200)));

    expect(await balances('user-1')).toEqual({ USD: 0.5 });
    await expectLedgerMatchesBalances();
  });

  it('leaves the payment pending when the credit fails, so it can be retried', async () => {
    const tranId = await startTopUp('user-1', 10);
    testApp.payway.setStatus(tranId, 'APPROVED');
    await testApp.sql('ALTER TABLE wallets ADD CONSTRAINT break_credit CHECK (balance < 5)');
    try {
      await testApp.callback({ tran_id: tranId }).expect(500);
    } finally {
      await testApp.sql('ALTER TABLE wallets DROP CONSTRAINT break_credit');
    }
    const { body } = await testApp.get(`/payment/${tranId}`);
    expect(body.data.status).toBe('PENDING');
    expect(await balances('user-1')).toEqual({ USD: 0 });

    await testApp.post(`/payment/${tranId}/check`).expect(200);
    expect(await balances('user-1')).toEqual({ USD: 10 });
  });

  it('keeps users and currencies apart', async () => {
    await topUp('user-1', 10);
    await topUp('user-1', 5000, 'KHR');
    await topUp('user-2', 3);
    expect(await balances('user-1')).toEqual({ KHR: 5000, USD: 10 });
    expect(await balances('user-2')).toEqual({ USD: 3 });
  });

  it('does not touch wallets for ordinary order payments', async () => {
    const { body } = await testApp
      .post('/payment/qr', { order_id: 'ORDER-1', amount: 1, currency: 'USD' })
      .expect(201);
    testApp.payway.setStatus(body.data.tran_id, 'APPROVED');
    await testApp.callback({ tran_id: body.data.tran_id }).expect(200);
    expect(await testApp.sql('SELECT 1 FROM wallet_entries')).toEqual([]);
  });

  it('refuses invalid amounts and user IDs', async () => {
    await testApp.post(`/wallet/${userUids['user-1']}/top-ups`, { amount: 0, currency: 'USD' }).expect(400);
    await testApp.post('/wallet/not-a-uuid/top-ups', { amount: 1, currency: 'USD' }).expect(400);
  });

  it('answers 404 for a user who does not exist, and creates no payment', async () => {
    const unknown = '00000000-0000-4000-8000-000000000000';
    await testApp.post(`/wallet/${unknown}/top-ups`, { amount: 1, currency: 'USD' }).expect(404);
    expect(await testApp.sql('SELECT 1 FROM payments')).toEqual([]);
  });
});

describe('spending', () => {
  it('takes the amount from the wallet', async () => {
    await topUp('user-1', 10);
    const response = await spend('user-1', 2.35, 'BUY-1').expect(200);
    expect(response.body.data).toMatchObject({ type: 'SPEND', amount: -2.35, balance_after: 7.65 });
    expect(await balances('user-1')).toEqual({ USD: 7.65 });
  });

  it('never spends more than the balance, even in parallel', async () => {
    await topUp('user-1', 5);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => spend('user-1', 1, `BUY-${i}`)),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
    expect(results.filter((r) => r.status === 422)).toHaveLength(5);
    expect(await balances('user-1')).toEqual({ USD: 0 });
    await expectLedgerMatchesBalances();
  });

  it('charges once when the same reference is sent again', async () => {
    await topUp('user-1', 10);
    const results = await Promise.all(Array.from({ length: 5 }, () => spend('user-1', 4, 'BUY-1')));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
    expect(await balances('user-1')).toEqual({ USD: 6 });
  });

  it('refuses a reused reference with a different amount', async () => {
    await topUp('user-1', 10);
    await spend('user-1', 4, 'BUY-1').expect(200);
    await spend('user-1', 5, 'BUY-1').expect(409);
    expect(await balances('user-1')).toEqual({ USD: 6 });
  });

  it.each([
    ['a negative amount', -5, 'USD'],
    ['zero', 0, 'USD'],
    ['a fraction of a cent', 0.001, 'USD'],
    ['a fraction of a riel', 1.5, 'KHR'],
  ])('refuses %s', async (_name, amount, currency) => {
    await topUp('user-1', 10);
    await spend('user-1', amount, 'BUY-1', currency).expect(400);
    expect(await balances('user-1')).toEqual({ USD: 10 });
  });

  it.each(['', 'BUY 1', 'BUY\u0000', 'BUY\ud800', 'x'.repeat(65)])(
    'refuses the unsafe reference %j',
    async (reference) => {
      await topUp('user-1', 10);
      await spend('user-1', 1, reference).expect(400);
    },
  );

  it('answers 404 when the user has no wallet in that currency', async () => {
    await topUp('user-1', 10);
    await spend('user-1', 100, 'BUY-1', 'KHR').expect(404);
  });
});

describe('the ledger', () => {
  it('cannot be edited or deleted, even with direct SQL', async () => {
    await topUp('user-1', 10);
    await expect(testApp.sql('UPDATE wallet_entries SET amount = 99')).rejects.toThrow(/append-only/);
    await expect(testApp.sql('DELETE FROM wallet_entries')).rejects.toThrow(/append-only/);
  });

  it('is listed newest first, one page at a time', async () => {
    await topUp('user-1', 10);
    await spend('user-1', 1, 'BUY-1').expect(200);
    await spend('user-1', 2, 'BUY-2').expect(200);

    const first = await testApp.get(`/wallet/${userUids['user-1']}/entries?currency=USD&limit=2`).expect(200);
    expect(first.body.data.map((e: { amount: number }) => e.amount)).toEqual([-2, -1]);
    const lastId = first.body.data[1].id as string;
    const second = await testApp
      .get(`/wallet/${userUids['user-1']}/entries?currency=USD&limit=2&before=${lastId}`)
      .expect(200);
    expect(second.body.data.map((e: { amount: number }) => e.amount)).toEqual([10]);
  });
});
