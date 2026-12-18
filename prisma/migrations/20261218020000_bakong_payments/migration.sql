-- Payments made with a KHQR paid straight into our Bakong account (payment_option
-- 'bakong_khqr'). Nothing changes for PayWay payments: both columns stay null.
ALTER TABLE payments
    ADD COLUMN qr_md5 character(32),
    ADD COLUMN bakong_hash character varying(100);

CREATE UNIQUE INDEX uq_payments_qr_md5 ON payments USING btree (qr_md5);
CREATE UNIQUE INDEX uq_payments_bakong_hash ON payments USING btree (bakong_hash);
