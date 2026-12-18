import { execFileSync } from 'node:child_process';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import pg from 'pg';
import { PaywayApiModule } from '../src/payway-api.module.js';
import { setupApp } from '../src/app.setup.js';
import { AuthService } from '../src/auth/auth.service.js';
import type { UserRole } from '../src/auth/user.model.js';
import { hashPassword } from '../src/auth/password.js';
import { BackgroundTasks } from '../src/common/background-tasks.js';
import { Env } from '../src/config/env.js';
import { MailService, type Mail } from '../src/mail/mail.service.js';
import { BAKONG_ACCOUNT, BAKONG_TOKEN, FakeBakong } from './fake-bakong.js';
import { FakePayway, MERCHANT_ID, PAYWAY_KEY, PAYWAY_RSA_KEY } from './fake-payway.js';

export const PASSWORD = 'correct-horse-battery';

const API_KEY = 'e2e-test-api-key-0001';
const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://payway:payway@localhost:5440/payway_test';

let isMigrated = false;

/** Brings the test database up to date, once per test file. */
function migrate(): void {
  if (isMigrated) return;
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL },
    stdio: 'pipe',
  });
  isMigrated = true;
}

/** The real app on a test database, talking to a fake PayWay and a fake Bakong. */
export class TestApp {
  /** For checks and setup in raw SQL, apart from the app's own connections. */
  private readonly db = new pg.Pool({ connectionString: DATABASE_URL, max: 2 });

  private constructor(
    readonly app: INestApplication<App>,
    readonly payway: FakePayway,
    readonly bakong: FakeBakong,
    /** Every email the app sent since the last clear(). */
    readonly outbox: Mail[],
  ) {}

  static async start(overrides: Partial<Env> = {}): Promise<TestApp> {
    migrate();
    const payway = new FakePayway();
    const bakong = new FakeBakong();
    const env: Env = {
      PORT: 3200,
      DATABASE_URL,
      API_KEY,
      PAYWAY_BASE_URL: await payway.start(),
      PAYWAY_MERCHANT_ID: MERCHANT_ID,
      PAYWAY_API_KEY: PAYWAY_KEY,
      PAYWAY_RSA_PUBLIC_KEY: PAYWAY_RSA_KEY,
      PAYWAY_CALLBACK_URL: 'https://shop.test/api/v1/payway/callback',
      PAYWAY_QR_TEMPLATE: 'template3_color',
      PAYWAY_TIMEOUT_MS: 2000,
      BAKONG_BASE_URL: await bakong.start(),
      BAKONG_ACCOUNT_ID: BAKONG_ACCOUNT,
      BAKONG_TOKEN,
      BAKONG_MERCHANT_NAME: 'Test Shop',
      BAKONG_MERCHANT_CITY: 'Phnom Penh',
      BAKONG_TIMEOUT_MS: 2000,
      THROTTLE_LIMIT: 1000,
      TRUST_PROXY_HOPS: 0,
      // Off, so that tests decide when a round runs.
      PENDING_CHECK_SECONDS: 0,
      RECONCILE_HOUR: -1,
      SMTP_URL: 'smtp://localhost:1',
      MAIL_FROM: 'Test <test@shop.test>',
      ...overrides,
    };
    const outbox: Mail[] = [];
    const moduleRef = await Test.createTestingModule({ imports: [PaywayApiModule] })
      .overrideProvider(Env)
      .useValue(env)
      .overrideProvider(MailService)
      .useValue({ send: (mail: Mail) => void outbox.push(mail) })
      .compile();
    const app = moduleRef.createNestApplication<INestApplication<App>>();
    setupApp(app);
    // One shared port, so parallel requests do not each open their own server.
    await app.listen(0, '127.0.0.1');
    return new TestApp(app, payway, bakong, outbox);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.payway.stop();
    await this.bakong.stop();
    await this.db.end();
  }

  async sql<T = Record<string, unknown>>(query: string, params?: unknown[]): Promise<T[]> {
    const { rows } = await this.db.query(query, params);
    return rows as T[];
  }

  async clear(): Promise<void> {
    await this.app.get(BackgroundTasks).whenIdle();
    this.outbox.length = 0;
    this.bakong.reset();
    await this.sql('TRUNCATE reconciliation_runs, reconciliation_issues, refunds, payments, wallet_entries, wallets, sessions, users, login_attempts, email_codes');
  }

  /** Adds a user directly, without the cost of hashing a password. */
  async createUser(email: string): Promise<string> {
    const [user] = await this.sql<{ uid: string }>(
      `INSERT INTO users (email, password_hash) VALUES ($1, 'unusable') RETURNING uid`,
      [email],
    );
    return user!.uid;
  }

  /** Adds a verified user, logs in, and returns helpers that send requests as them. */
  async signIn(email: string, role: UserRole = 'USER') {
    await this.sql(
      `INSERT INTO users (email, password_hash, role, email_verified_at) VALUES ($1, $2, $3, now())`,
      [email, await hashPassword(PASSWORD), role],
    );
    const { token, user } = await this.app.get(AuthService).login(email, PASSWORD);
    const server = this.app.getHttpServer();
    return {
      userUid: user.uid,
      token,
      get: (path: string) => request(server).get(`/api/v1${path}`).auth(token, { type: 'bearer' }),
      post: (path: string, body?: object) =>
        request(server).post(`/api/v1${path}`).auth(token, { type: 'bearer' }).send(body),
    };
  }

  post(path: string, body?: object) {
    return request(this.app.getHttpServer())
      .post(`/api/v1${path}`)
      .set('x-api-key', API_KEY)
      .send(body);
  }

  get(path: string) {
    return request(this.app.getHttpServer()).get(`/api/v1${path}`).set('x-api-key', API_KEY);
  }

  callback(body: object) {
    return request(this.app.getHttpServer()).post('/api/v1/payway/callback').send(body);
  }
}
