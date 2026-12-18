-- Baseline: the schema the TypeORM migrations had built by 1797415200000.
-- A database made by those migrations already has all of this: mark it applied
-- with `npx prisma migrate resolve --applied 0_init` (see docs/guide.md).

CREATE FUNCTION reject_wallet_entry_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        RAISE EXCEPTION 'wallet_entries is append-only';
      END $$;

CREATE TABLE email_codes (
    user_id uuid NOT NULL,
    purpose character varying(20) NOT NULL,
    code_hash character(64) NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    sent_at timestamp with time zone NOT NULL,
    day_started_at timestamp with time zone NOT NULL,
    sent_that_day integer NOT NULL,
    CONSTRAINT email_codes_purpose_check CHECK (((purpose)::text = ANY ((ARRAY['VERIFY_EMAIL'::character varying, 'RESET_PASSWORD'::character varying])::text[])))
);

CREATE TABLE login_attempts (
    email character varying(254) NOT NULL,
    count integer NOT NULL,
    started_at timestamp with time zone NOT NULL
);

CREATE TABLE payments (
    tran_id character varying(20) NOT NULL,
    order_id character varying(64) NOT NULL,
    amount numeric(14,2) NOT NULL,
    currency character varying(3) NOT NULL,
    payment_option character varying(20) NOT NULL,
    status character varying(10) NOT NULL,
    qr_string text,
    deeplink text,
    approval_code character varying(50),
    paid_amount numeric(14,2),
    paid_currency character varying(3),
    refunded_amount numeric(14,2) DEFAULT 0 NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    wallet_id uuid,
    last_checked_at timestamp with time zone,
    CONSTRAINT payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT payments_currency_check CHECK (((currency)::text = ANY ((ARRAY['USD'::character varying, 'KHR'::character varying])::text[]))),
    CONSTRAINT payments_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'DECLINED'::character varying, 'REFUNDED'::character varying, 'CANCELLED'::character varying, 'FAILED'::character varying, 'EXPIRED'::character varying])::text[])))
);

CREATE TABLE reconciliation_issues (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type character varying(20) NOT NULL,
    subject character varying(64) NOT NULL,
    detail text NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    resolved_by uuid,
    note character varying(500)
);

CREATE TABLE reconciliation_runs (
    report_date date NOT NULL,
    status character varying(10) NOT NULL,
    days jsonb DEFAULT '[]'::jsonb NOT NULL,
    recovered integer DEFAULT 0 NOT NULL,
    new_issues integer DEFAULT 0 NOT NULL,
    attempts integer DEFAULT 1 NOT NULL,
    error character varying(255),
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT reconciliation_runs_status_check CHECK (((status)::text = ANY ((ARRAY['RUNNING'::character varying, 'COMPLETED'::character varying, 'FAILED'::character varying])::text[])))
);

CREATE TABLE refunds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tran_id character varying(20) NOT NULL,
    reference character varying(64) NOT NULL,
    amount numeric(14,2) NOT NULL,
    refunded_before numeric(14,2) NOT NULL,
    status character varying(10) NOT NULL,
    reason character varying(255),
    requested_by uuid,
    failure_code character varying(20),
    failure_message character varying(255),
    last_checked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT refunds_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT refunds_refunded_before_check CHECK ((refunded_before >= (0)::numeric)),
    CONSTRAINT refunds_status_check CHECK (((status)::text = ANY ((ARRAY['PROCESSING'::character varying, 'SUCCEEDED'::character varying, 'FAILED'::character varying])::text[])))
);

CREATE TABLE sessions (
    token_hash character(64) NOT NULL,
    user_id uuid NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(254) NOT NULL,
    password_hash character varying(200) NOT NULL,
    role character varying(10) DEFAULT 'USER'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    email_verified_at timestamp with time zone,
    CONSTRAINT users_email_check CHECK (((email)::text = lower((email)::text))),
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['USER'::character varying, 'ADMIN'::character varying])::text[])))
);

CREATE TABLE wallet_entries (
    id bigint NOT NULL,
    wallet_id uuid NOT NULL,
    type character varying(10) NOT NULL,
    amount numeric(14,2) NOT NULL,
    balance_after numeric(14,2) NOT NULL,
    reference character varying(64) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT ck_wallet_entries_sign CHECK (((((type)::text = ANY ((ARRAY['TOPUP'::character varying, 'REVERSAL'::character varying])::text[])) AND (amount > (0)::numeric)) OR (((type)::text = ANY ((ARRAY['SPEND'::character varying, 'REFUND'::character varying])::text[])) AND (amount < (0)::numeric)))),
    CONSTRAINT wallet_entries_balance_after_check CHECK ((balance_after >= (0)::numeric))
);

ALTER TABLE wallet_entries ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME wallet_entries_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE wallets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    currency character varying(3) NOT NULL,
    balance numeric(14,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT wallets_balance_check CHECK ((balance >= (0)::numeric)),
    CONSTRAINT wallets_currency_check CHECK (((currency)::text = ANY ((ARRAY['USD'::character varying, 'KHR'::character varying])::text[])))
);

ALTER TABLE ONLY email_codes
    ADD CONSTRAINT email_codes_pkey PRIMARY KEY (user_id, purpose);

ALTER TABLE ONLY login_attempts
    ADD CONSTRAINT login_attempts_pkey PRIMARY KEY (email);

ALTER TABLE ONLY payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (tran_id);

ALTER TABLE ONLY reconciliation_issues
    ADD CONSTRAINT reconciliation_issues_pkey PRIMARY KEY (id);

ALTER TABLE ONLY reconciliation_runs
    ADD CONSTRAINT reconciliation_runs_pkey PRIMARY KEY (report_date);

ALTER TABLE ONLY refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (token_hash);

ALTER TABLE ONLY reconciliation_issues
    ADD CONSTRAINT uq_reconciliation_issues UNIQUE (type, subject);

ALTER TABLE ONLY refunds
    ADD CONSTRAINT uq_refunds_reference UNIQUE (tran_id, reference);

ALTER TABLE ONLY users
    ADD CONSTRAINT uq_users_email UNIQUE (email);

ALTER TABLE ONLY wallet_entries
    ADD CONSTRAINT uq_wallet_entries_reference UNIQUE (wallet_id, type, reference);

ALTER TABLE ONLY wallets
    ADD CONSTRAINT uq_wallets_user_currency UNIQUE (user_id, currency);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY wallet_entries
    ADD CONSTRAINT wallet_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY wallets
    ADD CONSTRAINT wallets_pkey PRIMARY KEY (id);

CREATE INDEX idx_login_attempts_started_at ON login_attempts USING btree (started_at);

CREATE INDEX idx_payments_created_at ON payments USING btree (created_at);

CREATE INDEX idx_payments_order_id ON payments USING btree (order_id);

CREATE INDEX idx_payments_unsettled ON payments USING btree (created_at) WHERE ((status)::text = ANY ((ARRAY['PENDING'::character varying, 'EXPIRED'::character varying])::text[]));

CREATE INDEX idx_sessions_user_id ON sessions USING btree (user_id);

CREATE INDEX idx_wallet_entries_wallet_id ON wallet_entries USING btree (wallet_id, id DESC);

CREATE UNIQUE INDEX uq_refunds_processing ON refunds USING btree (tran_id) WHERE ((status)::text = 'PROCESSING'::text);

CREATE TRIGGER wallet_entries_append_only BEFORE DELETE OR UPDATE ON wallet_entries FOR EACH ROW EXECUTE FUNCTION reject_wallet_entry_change();

ALTER TABLE ONLY email_codes
    ADD CONSTRAINT email_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY wallets
    ADD CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users(id);

ALTER TABLE ONLY payments
    ADD CONSTRAINT payments_wallet_id_fkey FOREIGN KEY (wallet_id) REFERENCES wallets(id);

ALTER TABLE ONLY reconciliation_issues
    ADD CONSTRAINT reconciliation_issues_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES users(id);

ALTER TABLE ONLY refunds
    ADD CONSTRAINT refunds_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES users(id);

ALTER TABLE ONLY refunds
    ADD CONSTRAINT refunds_tran_id_fkey FOREIGN KEY (tran_id) REFERENCES payments(tran_id);

ALTER TABLE ONLY sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY wallet_entries
    ADD CONSTRAINT wallet_entries_wallet_id_fkey FOREIGN KEY (wallet_id) REFERENCES wallets(id);

