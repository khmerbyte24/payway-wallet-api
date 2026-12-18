# PayWay Wallet API

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A wallet backend for Cambodia. Customers top up by scanning a KHQR code with their banking app,
and the balance updates once [ABA PayWay](https://developer.payway.com.kh) confirms the payment.

Showing a QR code is the easy part. Most of this project deals with what can go wrong around it:
forged callbacks, lost answers, double refunds, and totals that stop matching.

**Built with** TypeScript, NestJS 12, PostgreSQL 16, Prisma 7, OpenAPI, Vitest and Docker.

![Swagger UI listing the API endpoints](docs/swagger.png)

## How a top-up works

```mermaid
sequenceDiagram
    actor C as Customer
    participant A as Wallet API
    participant D as PostgreSQL
    participant P as ABA PayWay

    C->>A: Top up 10 USD
    A->>D: Save payment as PENDING
    A->>P: Create QR (signed with HMAC-SHA512)
    P-->>A: QR code
    A-->>C: Show QR code
    C->>P: Scan and pay
    P->>A: Callback with the transaction ID
    Note over A: Not trusted, because callbacks are not signed
    A->>P: Is this really paid, and how much?
    P-->>A: APPROVED, 10 USD
    A->>D: In one transaction: mark APPROVED and credit the wallet
    C->>A: Check my balance
    A-->>C: 10 USD
```

If the callback never arrives, a background job asks PayWay about the payment instead.

## Problems it solves

| Problem | Solution |
| --- | --- |
| **Anyone can send a fake "paid" callback.** PayWay documents no signature for callbacks. | The API only reads the transaction ID, then asks PayWay for the real status and amount. |
| **The same payment can be reported many times**, even in parallel. | The status change and the credit share one database transaction, guarded by a conditional update and a unique ledger reference. |
| **Two purchases can spend the same balance.** | A row lock on the wallet makes them wait for each other. The database also refuses a negative balance. |
| **A refund request times out.** PayWay has no idempotency key, so sending it again could refund twice. | The money is held first and the request is sent once. If the answer is lost, PayWay's refunded total decides what happened. |
| **Both sides drift apart without anyone noticing.** | A daily job compares 31 days of payments with PayWay. It credits missed payments and opens an issue for everything else. |
| **Someone edits a balance by hand.** | Every change is a row in an append-only ledger, protected by a trigger. The daily job checks each balance against it. |
| **Sign-up can reveal who has an account.** | Known and unknown emails get the same answer. Codes are stored only as keyed hashes and work once. |

## Features

- **Accounts:** email verification, password reset, revocable sessions, and user and admin roles
- **Wallets:** one balance per currency (USD and KHR) with a full history
- **Payments:** ABA KHQR, WeChat Pay and Alipay QR codes through PayWay, and optionally KHQR paid
  straight into your own Bakong account
- **Refunds:** full or partial, with a record of who asked and why
- **Reconciliation:** daily reports, an issue list, and email alerts for admins

## Run it

You need Node.js 22.13+, Docker, and a free
[PayWay sandbox account](https://sandbox.payway.com.kh/register-sandbox/).

```bash
npm install
npm run db:up
cp .env.example .env   # then fill in API_KEY and the PAYWAY_ values
npm run start:dev
```

To host the data on [Prisma Postgres](https://www.prisma.io/postgres) instead of local Docker,
see [Database](docs/guide.md#database).

- Swagger UI: http://localhost:3200/docs
- Test inbox, which catches every email: http://localhost:3202

Every answer is `{ isSuccess, data, message }`, every error `{ statusCode, error, message }`,
and fields are snake_case. The [guide](docs/guide.md) covers every endpoint, roles, refunds, reconciliation, and how to
receive callbacks on your machine.

## Tests

```bash
npm run db:up
npm run test:cov
```

The end-to-end tests run the real app on PostgreSQL against a
[fake PayWay](test/fake-payway.ts) that checks signatures, decrypts refund requests, and can
hang up halfway. They cover parallel callbacks, purchases racing with refunds, and lost
answers. CI fails below 80% coverage.

## Project structure

```
src/
  auth/             accounts, sessions, access levels
  wallets/          balances and the ledger
  payments/         QR payments, top-ups, refunds, background checks
  payway/           PayWay client: signing, encryption, error handling
  reconciliation/   daily comparison with PayWay
  database/         Prisma client and database helpers
  common/           response envelope, error filter, money helpers
prisma/             schema and SQL migrations
test/               end-to-end tests and the fake PayWay
```

## Status

This is a personal project. It is not affiliated with or endorsed by ABA Bank or PayWay.

Creating, checking and closing payments, and reading transactions, were tried against the
PayWay sandbox. Completed payments and successful refunds have only been tested against the
fake PayWay so far. Test them in the sandbox, and check the legal requirements for holding
customer money, before any real use.

## License

[MIT](LICENSE)
