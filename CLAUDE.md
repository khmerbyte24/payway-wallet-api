# PayWay Wallet API

A NestJS 12 API for wallets topped up through ABA PayWay KHQR payments: QR payments, refunds,
an append-only ledger and daily reconciliation. One app (not a monorepo), ESM, PostgreSQL 16
through Prisma 7. Port 3200, Swagger at `/docs`, routes under `/api/v1`.

## Commands

```bash
npm run db:up          # Postgres on :5440, test inbox on :3202
npm run start:dev      # applies migrations, then watches
npm run typecheck      # tsc --noEmit
npm test               # unit tests (src/**/*.spec.ts)
npm run test:e2e       # real app + Postgres + fake PayWay (test/*.e2e-spec.ts)
npm run db:migrate:new # new migration from prisma/schema.prisma (read the SQL before applying)
npx prisma generate    # after any schema change; output in src/generated (git-ignored)
```

## Layout

- `src/payway-api.module.ts` is the root module; `main.ts` boots it, `app.setup.ts` holds the
  HTTP setup shared with the e2e tests. `src/payway/` is the PayWay client, not the app;
  `src/bakong/` is the Bakong Open API client and KHQR maker.
- One folder per feature (`auth`, `wallets`, `payments`, `reconciliation`): module,
  controllers, service, repository, `<entity>.model.ts`, `dto/`, specs next to the code.
- Controllers are thin. Services hold the rules and throw Nest HTTP exceptions. Repositories
  are the only place that touches Prisma, because the money paths need row locks, raw SQL and
  transactions that the services should not see.
- `src/common/dto/default-response.dto.ts`: `ResponseDto` and `@ApiResponseOf(Model)`.
  `src/common/api-exception.filter.ts` turns every error into `{ statusCode, error, message }`.

## Conventions

- JSON fields, DTO fields and Prisma fields are snake_case and match the columns. Methods and
  local variables are camelCase (`userUid`, `tranId`).
- Controllers: `@ApiTags('UPPER_SNAKE')`, singular route (`payment`, `wallet/:user_uid`),
  `@Access('public' | 'user' | 'admin' | 'server')` (routes without it need the API key),
  `@CurrentUser()` for the signed-in user, `new ResponseDto(data)` for every answer.
- DTOs: `@ApiProperty({ example })` on every field, class-validator rules.
- Services: `private readonly logger = new Logger(X.name)`; log uids, never emails or codes.
- Prisma: snake_case plural models; surrogate keys are `uid` (UUIDv7 from the database's
  `uuid_v7()`), foreign keys `<entity>_uid`. Natural keys stay: `payments.tran_id` (PayWay's
  ID), `wallet_entries.id` (identity column that orders the ledger and pages its history).
- Migrations are named `YYYYMMDDHHMMSS_snake_case`. CHECK constraints, the append-only trigger
  and partial indexes live only in SQL; drop the `idx_payments_unsettled` DROP/CREATE that
  Prisma adds to every new migration.
- Raw SQL only through Prisma tagged templates (bound parameters), never string building.
- Specs: `describe('Class.method')` with plain-English `it`, hand-made mocks.

## Gotchas

- Money is `numeric(14,2)`; models convert to `number` via `src/database/numeric.ts` and add
  with `addMoney` (`src/common/money.ts`), never `+`.
- A callback body is never trusted: only `tran_id` is read, then PayWay is asked.
- Refunds are sent to PayWay exactly once; an unknown result stays `PROCESSING` until PayWay's
  refunded total decides it. Do not add retries.
- `bakong_khqr` payments skip PayWay: `src/bakong/` makes the KHQR locally and asks Bakong by
  MD5 (`payments.qr_md5`). Bakong has no callback, cancel, refund or transaction list, so those
  paths answer 409 or skip it. Branch on `isPaywayOption()`, never on a list of PayWay options.
- `wallet_entries` rejects UPDATE and DELETE; balances change only through
  `WalletsRepository.record`.
