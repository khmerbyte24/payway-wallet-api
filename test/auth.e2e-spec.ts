import type { HttpException } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../src/auth/auth.service.js';
import { PASSWORD, TestApp } from './test-app.js';

let testApp: TestApp;

beforeAll(async () => {
  testApp = await TestApp.start();
});
beforeEach(() => testApp.clear());
afterAll(() => testApp?.stop());

const send = (path: string, body: object) =>
  request(testApp.app.getHttpServer()).post(`/api/v1${path}`).send(body);

describe('register and login', () => {
  it('logs in, reads the profile and logs out', async () => {
    const { userUid } = await testApp.signIn('dara@shop.test');
    const loggedIn = await send('/auth/login', {
      email: ' DARA@shop.test ',
      password: PASSWORD,
    }).expect(200);
    const token = loggedIn.body.data.token as string;

    const as = (method: 'get' | 'post', path: string) =>
      request(testApp.app.getHttpServer())
        [method](`/api/v1${path}`)
        .auth(token, { type: 'bearer' });
    const me = await as('get', '/auth/me').expect(200);
    expect(me.body.data).toEqual({ uid: userUid, email: 'dara@shop.test', role: 'USER' });

    await as('post', '/auth/logout').expect(204);
    await as('get', '/auth/me').expect(401);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await testApp.signIn('dara@shop.test');
    const wrong = await send('/auth/login', { email: 'dara@shop.test', password: 'wrong-password' });
    const unknown = await send('/auth/login', { email: 'nobody@shop.test', password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('refuses a weak password and a chosen role', async () => {
    await send('/auth/register', { email: 'a@shop.test', password: 'short' }).expect(400);
    await send('/auth/register', { email: 'a@shop.test', password: PASSWORD, role: 'ADMIN' }).expect(
      400,
    );
  });

  it('stores neither the password nor the token', async () => {
    const { token } = await testApp.signIn('dara@shop.test');
    const stored = JSON.stringify(await testApp.sql('SELECT * FROM users, sessions'));
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(token);
  });

  it('stops accepting an expired session', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    await testApp.sql(`UPDATE sessions SET expires_at = now() - interval '1 second'`);
    await dara.get('/auth/me').expect(401);
  });

  it('limits guesses per email, wherever they come from', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    const auth = testApp.app.get(AuthService);
    const guess = (email: string) =>
      auth.login(email, 'wrong-password').then(
        () => 200,
        (error: HttpException) => error.getStatus(),
      );
    // The service is called directly: these stand for requests from many IPs.
    const known = await Promise.all(Array.from({ length: 13 }, () => guess('dara@shop.test')));
    const unknown = await Promise.all(Array.from({ length: 13 }, () => guess('no@shop.test')));
    expect(known.filter((status) => status === 429)).toHaveLength(3);
    expect(unknown.filter((status) => status === 429)).toHaveLength(3);

    // Signed-in devices keep working, and the limit ends after 15 minutes.
    await dara.get('/auth/me').expect(200);
    await testApp.sql(`UPDATE login_attempts SET started_at = now() - interval '16 minutes'`);
    await expect(auth.login('dara@shop.test', PASSWORD)).resolves.toBeDefined();
  });

  it('forgets earlier mistakes after a successful login', async () => {
    await testApp.signIn('dara@shop.test');
    const auth = testApp.app.get(AuthService);
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 8; i++) {
        await expect(auth.login('dara@shop.test', 'wrong-password')).rejects.toThrow('Wrong');
      }
      await auth.login('dara@shop.test', PASSWORD);
    }
  });

  it('counts requests before it looks at the token', async () => {
    const response = await request(testApp.app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    expect(response.headers).toHaveProperty('x-ratelimit-remaining');
  });

  it('limits login attempts per IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) {
      statuses.push((await send('/auth/login', { email: 'x@shop.test', password: 'x' })).status);
    }
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('own wallet', () => {
  it('tops up the wallet of the signed-in user', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    const { body } = await dara.post('/me/top-ups', { amount: 10, currency: 'USD' }).expect(201);
    const tranId = body.data.tran_id as string;
    testApp.payway.setStatus(tranId, 'APPROVED');
    await testApp.callback({ tran_id: tranId }).expect(200);

    expect((await dara.get(`/me/payments/${tranId}`).expect(200)).body.data.status).toBe('APPROVED');
    expect((await dara.get('/me/wallets').expect(200)).body.data).toEqual([
      { currency: 'USD', balance: 10 },
    ]);
    const entries = await dara.get('/me/wallets/entries?currency=USD').expect(200);
    expect(entries.body.data).toHaveLength(1);
  });

  it('allows 5 unpaid top-ups at a time, of at most an hour', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    const topUp = { amount: 1, currency: 'USD' };
    await dara.post('/me/top-ups', { ...topUp, lifetime_minutes: 61 }).expect(400);
    const tranIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      tranIds.push((await dara.post('/me/top-ups', topUp).expect(201)).body.data.tran_id);
    }
    await dara.post('/me/top-ups', topUp).expect(409);

    testApp.payway.setStatus(tranIds[0]!, 'APPROVED');
    await testApp.callback({ tran_id: tranIds[0] }).expect(200);
    await dara.post('/me/top-ups', topUp).expect(201);
  });

  it('hides everything from other users', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    const sok = await testApp.signIn('sok@shop.test');
    const { body } = await dara.post('/me/top-ups', { amount: 10, currency: 'USD' }).expect(201);

    await sok.get(`/me/payments/${body.data.tran_id}`).expect(404);
    expect((await sok.get('/me/wallets').expect(200)).body.data).toEqual([]);
    await sok.get(`/wallet/${dara.userUid}`).expect(403);
    await sok.post(`/wallet/${dara.userUid}/top-ups`, { amount: 1, currency: 'USD' }).expect(401);
  });

  it('does not show ordinary order payments to users', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    const order = { order_id: 'ORDER-1', amount: 1, currency: 'USD' };
    const { body } = await testApp.post('/payment/qr', order).expect(201);
    await dara.get(`/me/payments/${body.data.tran_id}`).expect(404);
  });

  it('refuses an attempt to choose another user in the body', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    const sok = await testApp.signIn('sok@shop.test');
    await dara
      .post('/me/top-ups', { amount: 1, currency: 'USD', user_uid: sok.userUid })
      .expect(400);
  });
});

describe('roles', () => {
  it('lets an admin look, but not move money', async () => {
    const admin = await testApp.signIn('admin@shop.test', 'ADMIN');
    const dara = await testApp.signIn('dara@shop.test');
    const { body } = await dara.post('/me/top-ups', { amount: 10, currency: 'USD' }).expect(201);
    const { tran_id: tranId } = body.data;

    await admin.get(`/wallet/${dara.userUid}`).expect(200);
    await admin.get(`/wallet/${dara.userUid}/entries?currency=USD`).expect(200);
    await admin.get(`/payment/${tranId}`).expect(200);
    await admin.post(`/payment/${tranId}/check`).expect(200);

    const spend = { amount: 1, currency: 'USD', reference: 'X' };
    await admin.post(`/wallet/${dara.userUid}/spend`, spend).expect(401);
    await admin.post(`/payment/${tranId}/close`).expect(401);
  });

  it('keeps users out of every admin and server route', async () => {
    const dara = await testApp.signIn('dara@shop.test');
    await dara.get('/payment/X').expect(403);
    await dara.post('/payment/X/check').expect(403);
    await dara.post('/payment/X/close').expect(401);
    await dara.post('/payment/qr', { order_id: 'A', amount: 1, currency: 'USD' }).expect(401);
    const spend = { amount: 1, currency: 'USD', reference: 'X' };
    await dara.post(`/wallet/${dara.userUid}/spend`, spend).expect(401);
  });

  it('refuses the API key on user routes, because it belongs to no user', async () => {
    await testApp.get('/me/wallets').expect(401);
    await testApp.get('/auth/me').expect(401);
  });
});
