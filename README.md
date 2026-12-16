# PayWay QR Payment API

Accept ABA KHQR, WeChat Pay and Alipay through [ABA PayWay](https://developer.payway.com.kh/aba-qr-api/overview).
NestJS 12, PostgreSQL 16, OpenAPI (Swagger).

## Run it

Needs Node.js 22.13+ and Docker.

```bash
npm install
npm run db:up
cp .env.example .env   # then fill in API_KEY and the PAYWAY_ values
npm run start:dev
```

- Swagger UI: http://localhost:3200/docs
- OpenAPI JSON: http://localhost:3200/docs/openapi.json

Database migrations run when the app starts. Get a merchant ID and API key from the
[PayWay sandbox](https://sandbox.payway.com.kh/register-sandbox/).

## Who can call what

| Access | Sends | Can do |
| --- | --- | --- |
| User | `Authorization: Bearer <token>` from login | Use their own wallet only |
| Admin | Same, with the `ADMIN` role | Also look at any wallet or payment, and re-check one |
| Server | `x-api-key` | Everything that moves money for any user, such as `spend` |

Web and mobile apps log users in and send the token. Never put the `x-api-key` in them.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/api/v1/auth/register` | Anyone | Create an account and email a code |
| POST | `/api/v1/auth/verify-email` | Anyone | Confirm the email with the code, and log in |
| POST | `/api/v1/auth/login` | Anyone | Get a token for 7 days |
| POST | `/api/v1/auth/forgot-password` | Anyone | Email a code to set a new password |
| POST | `/api/v1/auth/reset-password` | Anyone | Set a new password with the code |
| POST | `/api/v1/auth/logout` | User | Make the token stop working |
| GET | `/api/v1/auth/me` | User | My account |
| POST | `/api/v1/me/topups` | User | Create a QR that tops up my wallet |
| GET | `/api/v1/me/payments/:tranId` | User | See whether my top-up was paid |
| GET | `/api/v1/me/wallets` | User | My balances |
| GET | `/api/v1/me/wallets/entries` | User | My wallet history |
| GET | `/api/v1/wallets/:userId` | Admin, server | A user's balances |
| GET | `/api/v1/wallets/:userId/entries` | Admin, server | A user's wallet history |
| GET | `/api/v1/payments/:tranId` | Admin, server | Read any payment |
| POST | `/api/v1/payments/:tranId/check` | Admin, server | Update the status from PayWay |
| POST | `/api/v1/payments/:tranId/close` | Server | Cancel a pending payment |
| POST | `/api/v1/payments/:tranId/refunds` | Admin | Refund all or part of a payment |
| GET | `/api/v1/payments/:tranId/refunds` | Admin | List the refunds of a payment |
| GET, POST | `/api/v1/reconciliation/runs` | Admin | Read the daily reports, or repeat the latest |
| GET | `/api/v1/reconciliation/issues` | Admin | List differences with PayWay |
| POST | `/api/v1/reconciliation/issues/:id/resolve` | Admin | Close a difference with a note |
| POST | `/api/v1/payments/qr` | Server | Create a payment without a wallet |
| POST | `/api/v1/wallets/:userId/topups` | Server | Create a top-up QR for a user |
| POST | `/api/v1/wallets/:userId/spend` | Server | Pay from a user's wallet |
| POST | `/api/v1/payway/callback` | PayWay | Called after a payment |

### Signing up

1. `register` with an email and password. The API emails an 8-character code that works for
   15 minutes.
2. `verify-email` with the same email and password, and the code. It returns the token.

The app should keep the password until step 2. If the user leaves in between, `login` answers
403 with the code `EMAIL_NOT_VERIFIED` and emails a new code. `register` gives the same answer
when the email already has an account, and the owner gets an email instead.

Each kind of code (sign-up, password reset) is sent at most once a minute and 10 times a day
per user. In development every email
lands in a local inbox at http://localhost:3202 and none is really sent. For production, set
`SMTP_URL` and `MAIL_FROM` to your mail provider. The texts are in `src/auth/auth-mails.ts`.

### Admins

There is no endpoint that makes someone an admin. Do it in the database:

```bash
docker compose exec postgres psql -U payway -c "UPDATE users SET role = 'ADMIN' WHERE email = 'you@example.com'"
```

Limits: 20 logins a minute per IP and 10 per email every 15 minutes, and 5 unpaid top-ups per
user. Behind a proxy, set `TRUST_PROXY_HOPS`, or all clients count as one IP.

```bash
curl -X POST http://localhost:3200/api/v1/payments/qr \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"orderId":"ORDER-1001","amount":1.5,"currency":"USD"}'
```

## How a payment is confirmed

1. `POST /payments/qr` stores a `PENDING` payment and returns the QR to display.
2. The customer pays, and PayWay calls `/payway/callback`.
3. The callback body is not trusted, because PayWay documents no signature for it. The API
   takes only `tran_id` and asks PayWay's Check transaction API for the status and amount.
4. The payment becomes `APPROVED` only if PayWay confirms it and the amount matches.

If a callback is lost, a background job finds the payment anyway. Every `PENDING_CHECK_SECONDS`
(30 by default) it asks PayWay about pending payments that are at least a minute old, and less
often as they age. A payment still unpaid 10 minutes after its QR ran out becomes `EXPIRED`;
it is still checked every 4 hours for 2 days, in case PayWay settles a payment late. Call `/check` to ask at once.

PayWay only answers for 7 days. A payment still `PENDING` after that (PayWay could not answer
for it all week) needs a manual check in the PayWay portal.

## Wallets

Each user has one balance per currency, and every wallet belongs to a row in `users`.

- **Top-up:** the wallet is credited in the same database transaction that marks the payment
  `APPROVED`, so it happens once however many callbacks arrive.
- **Spend:** send a unique `reference` for each purchase and reuse it when you retry. The
  wallet is charged once per reference and currency. A balance that is too low returns 422.
- **Ledger:** `wallet_entries` is append-only; a database trigger blocks edits and deletes.
  Always change a balance through the ledger, never by updating `wallets` directly.

This query must always return no rows:

```sql
SELECT w.id, w.balance, SUM(e.amount) FROM wallets w
LEFT JOIN wallet_entries e ON e.wallet_id = w.id
GROUP BY w.id HAVING w.balance <> COALESCE(SUM(e.amount), 0);
```

## Refunds

Set `PAYWAY_RSA_PUBLIC_KEY` first; until then refunds answer 503. Then an admin can call
`POST /payments/{tranId}/refunds` with an `amount`, a unique `reference` and an optional
`reason`, up to 30 days after the payment was created. Partial refunds are fine.

1. For a top-up, the money leaves the wallet first (`REFUND` in the ledger). If the customer
   already spent it, the answer is 422 and PayWay is not asked.
2. The refund is sent to PayWay once. PayWay has no protection against repeats, so the API
   never sends it again by itself.
3. Read `data.status` in the answer:
   - `SUCCEEDED`: the customer got the money.
   - `FAILED`: PayWay refused, and the money is back in the wallet (`REVERSAL`). To try again,
     use a new `reference`.
   - `PROCESSING`: no clear answer. **Do not refund by hand.** The background job compares
     PayWay's refunded total until it is sure. If PayWay shows no refund for 24 hours, the
     money goes back to the wallet.

"needs review" in the error log means PayWay's total does not match, so a person has to look.
Always refund through this API: a refund made in the PayWay portal does not reduce the wallet.

## Daily reconciliation

Every day after `RECONCILE_HOUR` (2 in the morning, Cambodian time) the API compares its
payments and refunds with PayWay's transaction list. Each report covers the 31 days up to
yesterday, because a payment can be refunded for 30 days. A failed report is tried again every
hour.

- `GET /reconciliation/runs`: the reports, with totals per day for both sides.
- `POST /reconciliation/runs`: repeat the latest report now.
- `GET /reconciliation/issues`: the open differences.
- `POST /reconciliation/issues/{id}/resolve`: close one with a `note`, and its
  `detail` as you read it. It opens again if its numbers change.

A payment that PayWay says was paid, but that we missed, is credited automatically (less
what PayWay already refunded) and counted in `recovered`. Nothing else moves money. Verified admins get an email when something is new:

| Issue | Meaning | What to do |
|---|---|---|
| `UNKNOWN_PAYMENT` | PayWay received money that we have no record of | Find the customer; refund it in the PayWay portal if needed |
| `REFUND_MISMATCH` | Refunded outside this API, a refund PayWay does not have, or a wallet credited wrongly | Read the numbers in `detail`. For a portal refund, charge the wallet with `/wallets/{userId}/spend` and a reference like `PORTAL-REFUND-<tranId>` |
| `AMOUNT_MISMATCH` | The amounts differ | Ask PayWay |
| `MISSING_AT_PAYWAY` | Paid here, but not at PayWay | Ask PayWay before the customer spends it |
| `NOT_APPROVED` | Paid at PayWay, and could not be updated here | Call `/payments/{tranId}/check` |
| `LEDGER_MISMATCH` | A balance was changed without the ledger | Find who changed the database |

This compares with PayWay's records. It does not check that PayWay's settlement arrived in your
bank account: compare that with your ABA statement.

## Receiving callbacks on your machine

PayWay needs a public URL. Open a tunnel (for example `ngrok http 3200`) and set
`PAYWAY_CALLBACK_URL=https://<tunnel-host>/api/v1/payway/callback` and `TRUST_PROXY_HOPS=1`.

## Tests

```bash
npm test           # unit tests
npm run test:e2e   # HTTP tests with PostgreSQL and a local fake PayWay
npm run test:cov   # everything, with coverage
```
