-- Surrogate keys become `uid` (UUIDv7) and foreign keys `<entity>_uid`.
-- Only names and defaults change: no row is rewritten, and existing UUIDv4 values
-- stay valid. New rows get a UUIDv7, which sorts by creation time.

-- PostgreSQL 16 has no uuidv7(). This builds one from gen_random_uuid(): the first
-- 48 bits become the Unix time in milliseconds, and the version nibble 4 becomes 7.
CREATE FUNCTION uuid_v7() RETURNS uuid
    LANGUAGE sql VOLATILE
    AS $$
      SELECT encode(
        set_bit(
          set_bit(
            overlay(uuid_send(gen_random_uuid())
              PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
              FROM 1 FOR 6),
            52, 1),
          53, 1),
        'hex')::uuid
    $$;

ALTER TABLE users RENAME COLUMN id TO uid;
ALTER TABLE users ALTER COLUMN uid SET DEFAULT uuid_v7();

ALTER TABLE sessions RENAME COLUMN user_id TO user_uid;
ALTER TABLE sessions RENAME CONSTRAINT sessions_user_id_fkey TO sessions_user_uid_fkey;
ALTER INDEX idx_sessions_user_id RENAME TO idx_sessions_user_uid;

ALTER TABLE email_codes RENAME COLUMN user_id TO user_uid;
ALTER TABLE email_codes RENAME CONSTRAINT email_codes_user_id_fkey TO email_codes_user_uid_fkey;

ALTER TABLE wallets RENAME COLUMN id TO uid;
ALTER TABLE wallets ALTER COLUMN uid SET DEFAULT uuid_v7();
ALTER TABLE wallets RENAME COLUMN user_id TO user_uid;

ALTER TABLE wallet_entries RENAME COLUMN wallet_id TO wallet_uid;
ALTER TABLE wallet_entries RENAME CONSTRAINT wallet_entries_wallet_id_fkey TO wallet_entries_wallet_uid_fkey;
ALTER INDEX idx_wallet_entries_wallet_id RENAME TO idx_wallet_entries_wallet_uid;

ALTER TABLE payments RENAME COLUMN wallet_id TO wallet_uid;
ALTER TABLE payments RENAME CONSTRAINT payments_wallet_id_fkey TO payments_wallet_uid_fkey;

ALTER TABLE refunds RENAME COLUMN id TO uid;
ALTER TABLE refunds ALTER COLUMN uid SET DEFAULT uuid_v7();
ALTER TABLE refunds RENAME COLUMN requested_by TO requester_uid;
ALTER TABLE refunds RENAME CONSTRAINT refunds_requested_by_fkey TO refunds_requester_uid_fkey;

ALTER TABLE reconciliation_issues RENAME COLUMN id TO uid;
ALTER TABLE reconciliation_issues ALTER COLUMN uid SET DEFAULT uuid_v7();
ALTER TABLE reconciliation_issues RENAME COLUMN resolved_by TO resolver_uid;
ALTER TABLE reconciliation_issues RENAME CONSTRAINT reconciliation_issues_resolved_by_fkey TO reconciliation_issues_resolver_uid_fkey;
