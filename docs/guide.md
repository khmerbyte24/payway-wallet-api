# Guide

How to use and operate the API. For an overview, see the [README](../README.md).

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
| POST | `/api/v1/me/top-ups` | User | Create a QR that tops up my wallet |
| GET | `/api/v1/me/payments/:tran_id` | User | See whether my top-up was paid |
| GET | `/api/v1/me/wallets` | User | My balances |
| GET | `/api/v1/me/wallets/entries` | User | My wallet history |
| GET | `/api/v1/wallet/:user_uid` | Admin, server | A user's balances |
| GET | `/api/v1/wallet/:user_uid/entries` | Admin, server | A user's wallet history |
| GET | `/api/v1/payment/:tran_id` | Admin, server | Read any payment |
| POST | `/api/v1/payment/:tran_id/check` | Admin, server | Update the status from PayWay |
| POST | `/api/v1/payment/:tran_id/close` | Server | Cancel a pending payment |
| POST | `/api/v1/payment/:tran_id/refunds` | Admin | Refund all or part of a payment |
| GET | `/api/v1/payment/:tran_id/refunds` | Admin | List the refunds of a payment |
| GET, POST | `/api/v1/reconciliation/runs` | Admin | Read the daily reports, or repeat the latest |
| GET | `/api/v1/reconciliation/issues` | Admin | List differences with PayWay |
| POST | `/api/v1/reconciliation/issues/:uid/resolve` | Admin | Close a difference with a note |
| POST | `/api/v1/payment/qr` | Server | Create a payment without a wallet |
| POST | `/api/v1/wallet/:user_uid/top-ups` | Server | Create a top-up QR for a user |
| POST | `/api/v1/wallet/:user_uid/spend` | Server | Pay from a user's wallet |
| POST | `/api/v1/payway/callback` | PayWay | Called after a payment |

### Requests and responses

Field names are snake_case in both directions (`order_id`, `payment_option`, `wallet_uid`),
the same as the database columns. Records are identified by a `uid` (UUIDv7); a payment by
PayWay's `tran_id`.

Every success answers `{ "isSuccess": true, "data": ..., "message": ... }`; `data` is missing
when there is nothing to return. Every failure answers
`{ "statusCode": 409, "error": "CONFLICT", "message": "..." }`. Branch on `error`, which is a
stable code such as `EMAIL_NOT_VERIFIED`, `PAYWAY_UNAVAILABLE` or `PAYWAY_<code>`, and show
`message` to people.

### Signing up

1. `register` with an email and password. The API emails an 8-character code that works for
   15 minutes.
2. `verify-email` with the same email and password, and the code. It returns the token.

The app should keep the password until step 2. If the user leaves in between, `login` answers
403 with the code `EMAIL_NOT_VERIFIED` and emails a new code. `register` gives the same answer
when the email already has an account, and the owner gets an email instead.

Each kind of code (sign-up, password reset) is sent at most once a minute and 10 times a day
per user. In development every email lands in a local inbox at http://localhost:3202 and none
is really sent. For production, set `SMTP_URL` and `MAIL_FROM` to your mail provider. The texts are in [`src/auth/auth-mails.ts`](../src/auth/auth-mails.ts).

### Database

The app talks to PostgreSQL through [Prisma](https://www.prisma.io/orm). The tables are in
[`prisma/schema.prisma`](../prisma/schema.prisma), and the SQL that makes them in
[`prisma/migrations`](../prisma/migrations). `npm start` and `npm run start:dev` apply new
migrations first (`prisma migrate deploy`), so the app creates its tables on the first start.

Rules that Prisma cannot describe live only in the migration SQL: the CHECK constraints, the
trigger that keeps `wallet_entries` append-only, and the partial indexes. To change the
tables, edit the schema, run `npm run db:migrate:new`, and read the SQL it writes before you
apply it. Prisma reads the index `idx_payments_unsettled` back in a form it does not
recognize, so each new migration starts by dropping and re-creating it: delete those lines.

**Upgrading a database made by the TypeORM version.** It already has every table of
`0_init`. Tell Prisma so once, before the first start, or the start fails with "relation
already exists":

```bash
npx prisma migrate resolve --applied 0_init
```

The next start then applies the later migrations, such as `20261218000000_uid_columns`, which
renames `id` to `uid` and `user_id` to `user_uid` without rewriting any row. The old
`migrations` table is no longer used; `DROP TABLE migrations` removes it.

New migrations are named `YYYYMMDDHHMMSS_snake_case_description`.

**Prisma Postgres.** The app works with any PostgreSQL database in `DATABASE_URL`. To use
Prisma Postgres:

1. Create a database at [console.prisma.io](https://console.prisma.io). Pick the region closest
   to your server; it cannot be changed later.
2. Click **Connect** and copy the direct connection string, with **Connection pooling** off.
   The app runs its migrations over this connection, and Prisma advises against pooling there.
3. Put it in `.env` as `DATABASE_URL`, with `sslmode=require` changed to `sslmode=verify-full`.
4. On the free plan, set `PENDING_CHECK_SECONDS=120` or more. At 30 seconds, an idle app alone
   uses about 173,000 of the 200,000 operations a month.

The tests use the local Docker database. Never point `TEST_DATABASE_URL` at real data: they
empty every table.

### Admins

There is no endpoint that makes someone an admin. Do it in the database:

```bash
docker compose exec postgres psql -U payway -c "UPDATE users SET role = 'ADMIN' WHERE email = 'you@example.com'"
```

On Prisma Postgres, run the same `UPDATE` with `psql "<your connection string>"`.

Limits: 20 logins a minute per IP and 10 per email every 15 minutes, and 5 unpaid top-ups per
user. Behind a proxy, set `TRUST_PROXY_HOPS`, or all clients count as one IP.

```bash
curl -X POST http://localhost:3200/api/v1/payment/qr \
  -H "x-api-key: $API_KEY" -H 'Content-Type: application/json' \
  -d '{"order_id":"ORDER-1001","amount":1.5,"currency":"USD"}'
```

## How a payment is confirmed

1. `POST /payment/qr` stores a `PENDING` payment and returns the QR to display.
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

## Bakong KHQR

A second way to pay: `payment_option: "bakong_khqr"` on `POST /payment/qr` or a top-up. The
money goes straight into your own Bakong account, and PayWay is not involved.

**Setup.** Register at the [Bakong Open API](https://api-bakong.nbc.gov.kh/register) with the
email of your Bakong account, then set `BAKONG_ACCOUNT_ID` (as in `name@bank`), `BAKONG_TOKEN`
and `BAKONG_MERCHANT_NAME`. Without `BAKONG_ACCOUNT_ID` the option answers 503 and PayWay keeps
working as before.

**How a payment is confirmed.** The API makes the KHQR itself with the NBC's `bakong-khqr`
library and stores its MD5 hash. Bakong sends no callback, so the background job and `/check`
ask Bakong's `check_transaction_by_md5` instead. A payment becomes `APPROVED` only if the money
went to `BAKONG_ACCOUNT_ID`, for the exact amount and currency; anything else answers 502 and
leaves it `PENDING`, with an error in the log. Bakong's transfer hash is saved in `bakong_hash`.

**What Bakong cannot do.**

- Cancel a QR: `/close` answers 409. The QR stops working at `expires_at`.
- Refund: `/refunds` answers 409. Send the money back from your banking app. For a top-up,
  first take it out of the wallet with `/wallet/{user_uid}/spend` and a reference like
  `BAKONG-REFUND-<tran_id>`.
- Reconcile: the daily comparison is with PayWay only, so it skips Bakong payments. Compare
  them with your Bakong account statement, using `bakong_hash`.

**The token expires.** At startup the API logs a warning two weeks before `BAKONG_TOKEN`
expires, and an error once it has. While Bakong refuses the token, checks answer
502 `BAKONG_UNAVAILABLE` and Bakong payments stay `PENDING` (nothing is lost: they are approved
once a new token is set). Renew it on the Bakong Open API site, or with `POST /v1/renew_token`
and your registered email, then restart with the new value.

Some users report that Bakong's API only answers requests from Cambodia. If every check times
out, try the API from a server in Cambodia.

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
SELECT w.uid, w.balance, SUM(e.amount) FROM wallets w
LEFT JOIN wallet_entries e ON e.wallet_uid = w.uid
GROUP BY w.uid HAVING w.balance <> COALESCE(SUM(e.amount), 0);
```

## Refunds

Set `PAYWAY_RSA_PUBLIC_KEY` first; until then refunds answer 503. Then an admin can call
`POST /payment/{tran_id}/refunds` with an `amount`, a unique `reference` and an optional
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
- `POST /reconciliation/issues/{uid}/resolve`: close one with a `note`, and its
  `detail` as you read it. It opens again if its numbers change.

A payment that PayWay says was paid, but that we missed, is credited automatically (less
what PayWay already refunded) and counted in `recovered`. Nothing else moves money. Verified admins get an email when something is new:

| Issue | Meaning | What to do |
|---|---|---|
| `UNKNOWN_PAYMENT` | PayWay received money that we have no record of | Find the customer; refund it in the PayWay portal if needed |
| `REFUND_MISMATCH` | Refunded outside this API, a refund PayWay does not have, or a wallet credited wrongly | Read the numbers in `detail`. For a portal refund, charge the wallet with `/wallet/{user_uid}/spend` and a reference like `PORTAL-REFUND-<tran_id>` |
| `AMOUNT_MISMATCH` | The amounts differ | Ask PayWay |
| `MISSING_AT_PAYWAY` | Paid here, but not at PayWay | Ask PayWay before the customer spends it |
| `NOT_APPROVED` | Paid at PayWay, and could not be updated here | Call `/payment/{tran_id}/check` |
| `LEDGER_MISMATCH` | A balance was changed without the ledger | Find who changed the database |

Bakong KHQR payments are not compared: see "Bakong KHQR" above.

This compares with PayWay's records. It does not check that PayWay's settlement arrived in your
bank account: compare that with your ABA statement.

## Receiving callbacks on your machine

PayWay needs a public URL. Open a tunnel (for example `ngrok http 3200`) and set
`PAYWAY_CALLBACK_URL=https://<tunnel-host>/api/v1/payway/callback` and `TRUST_PROXY_HOPS=1`.
