import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BackgroundTasks } from '../src/common/background-tasks.js';
import { EmailCodesService } from '../src/auth/email-codes.service.js';
import { hashPassword } from '../src/auth/password.js';
import type { User } from '../src/auth/user.entity.js';
import { PASSWORD, TestApp } from './test-app.js';

let testApp: TestApp;

beforeAll(async () => {
  testApp = await TestApp.start();
});
beforeEach(() => testApp.clear());
afterAll(() => testApp?.stop());

const EMAIL = 'dara@shop.test';
const NEW_PASSWORD = 'another-horse-battery';

const send = (path: string, body: object) =>
  request(testApp.app.getHttpServer()).post(`/api/v1/auth${path}`).send(body);

/** Waits for the background work as well, so that the email is in the outbox. */
const settled = async (pending: request.Test): Promise<request.Response> => {
  const response = await pending;
  await testApp.app.get(BackgroundTasks).whenIdle();
  return response;
};

const register = (password = PASSWORD, email = EMAIL) =>
  settled(send('/register', { email, password }).expect(202));
const forgot = (email = EMAIL) => settled(send('/forgot-password', { email }).expect(202));
const login = (password = PASSWORD) => send('/login', { email: EMAIL, password });
const verify = (code: string, password = PASSWORD) =>
  send('/verify-email', { email: EMAIL, password, code });

const lastCode = (): string => {
  const code = /\b[A-Z2-9]{4}-[A-Z2-9]{4}\b/.exec(testApp.outbox.at(-1)?.text ?? '')?.[0];
  if (!code) throw new Error('No code was emailed');
  return code;
};
/** Moves every code into the past, as if this many minutes had gone by. */
const wait = (minutes: number) =>
  testApp.sql(
    `UPDATE email_codes SET sent_at = sent_at - $1::int * interval '1 minute',
                            expires_at = expires_at - $1::int * interval '1 minute'`,
    [minutes],
  );

describe('registering', () => {
  it('gives access only after the emailed code is entered', async () => {
    const registered = await register(PASSWORD, '  Dara@Shop.Test ');
    expect(registered.body).toEqual({ success: true });
    expect(testApp.outbox).toHaveLength(1);
    expect(testApp.outbox[0]).toMatchObject({ to: EMAIL });

    const blocked = await login().expect(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const verified = await verify(lastCode()).expect(200);
    expect(verified.body.data).toMatchObject({ user: { email: EMAIL }, token: expect.any(String) });
    await login().expect(200);
  });

  it('accepts the code in lower case and without the dash, but only once', async () => {
    await register();
    const code = lastCode().toLowerCase().replace('-', '');
    await verify(code).expect(200);
    await verify(code).expect(400);
  });

  it('refuses a wrong, expired or missing code', async () => {
    await register();
    const code = lastCode();
    await verify('AAAA-AAAA').expect(400);
    await wait(16);
    await verify(code).expect(400);
    await login().expect(403);
  });

  it('answers the same for a new and a taken email, and tells the owner by email', async () => {
    await testApp.signIn(EMAIL);
    const taken = await register(NEW_PASSWORD);
    const fresh = await register(PASSWORD, 'new@shop.test');
    expect(taken.body).toEqual(fresh.body);
    expect(testApp.outbox.map((mail) => mail.to)).toEqual([EMAIL, 'new@shop.test']);
    await login(PASSWORD).expect(200);
    await login(NEW_PASSWORD).expect(401);
  });

  it('does not let someone plant their own password on an email they do not own', async () => {
    const attackerPassword = 'attacker-horse-battery';
    await register(PASSWORD);
    await wait(2);
    await register(attackerPassword);
    // The owner enters the newest code with the password they chose themselves.
    await verify(lastCode(), PASSWORD).expect(401);
    await login(attackerPassword).expect(403);
  });

  it('never changes the password of an account verified a moment earlier', async () => {
    const dara = await testApp.signIn(EMAIL);
    // What a register request still holds if it read the user just before that.
    const stale = { id: dara.userId, email: EMAIL, emailVerifiedAt: null } as User;
    const attackerPassword = 'attacker-horse-battery';
    const codes = testApp.app.get(EmailCodesService);

    await codes.send(stale, 'VERIFY_EMAIL', await hashPassword(attackerPassword));

    await login(attackerPassword).expect(401);
    await login(PASSWORD).expect(200);
    expect(testApp.outbox).toEqual([]);
  });

  it('lets the owner take over an email someone else registered first', async () => {
    await register('attacker-horse-battery');
    await wait(2);
    await register(PASSWORD);
    await verify(lastCode(), PASSWORD).expect(200);
    await login('attacker-horse-battery').expect(401);
  });
});

describe('sending codes', () => {
  it('sends a new code when an unverified user logs in, at most once a minute', async () => {
    await register();
    await login().expect(403);
    expect(testApp.outbox).toHaveLength(1);
    await wait(2);
    await login().expect(403);
    expect(testApp.outbox).toHaveLength(2);
    await verify(lastCode()).expect(200);
  });

  it('sends at most 10 codes a day', async () => {
    await testApp.signIn(EMAIL);
    for (let i = 0; i < 12; i++) {
      await forgot();
      await wait(2);
    }
    expect(testApp.outbox).toHaveLength(10);
  });

  it('does not store codes in readable form', async () => {
    await register();
    const stored = JSON.stringify(await testApp.sql('SELECT * FROM email_codes'));
    expect(stored).not.toContain(lastCode());
    expect(stored).not.toContain(lastCode().replace('-', ''));
  });
});

describe('forgotten password', () => {
  const reset = (code: string, password = NEW_PASSWORD) =>
    send('/reset-password', { email: EMAIL, code, password });

  it('sets a new password and signs out every device', async () => {
    const dara = await testApp.signIn(EMAIL);
    await forgot();

    await reset(lastCode()).expect(204);

    await dara.get('/auth/me').expect(401);
    await login(PASSWORD).expect(401);
    await login(NEW_PASSWORD).expect(200);
    await reset(lastCode(), 'third-horse-battery').expect(400);
  });

  it('answers the same for an unknown email and sends nothing', async () => {
    const known = await testApp.signIn(EMAIL).then(() => forgot());
    const unknown = await forgot('nobody@shop.test');
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(testApp.outbox).toHaveLength(1);
    await send('/reset-password', {
      email: 'nobody@shop.test',
      code: lastCode(),
      password: NEW_PASSWORD,
    }).expect(400);
  });

  it('works after the login limit was reached', async () => {
    await testApp.signIn(EMAIL);
    await testApp.sql(`INSERT INTO login_attempts VALUES ($1, 99, now())`, [EMAIL]);
    await login().expect(429);
    await forgot();
    await reset(lastCode()).expect(204);
    await login(NEW_PASSWORD).expect(200);
  });

  it('keeps verification codes and reset codes apart', async () => {
    await register();
    await reset(lastCode()).expect(400);
  });

  it('refuses a weak new password without using up the code', async () => {
    await testApp.signIn(EMAIL);
    await forgot();
    await reset(lastCode(), 'short').expect(400);
    await reset(lastCode()).expect(204);
  });
});
