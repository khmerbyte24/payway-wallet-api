import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateWallets1797386400000 implements MigrationInterface {
  name = 'CreateWallets1797386400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE wallets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id varchar(64) NOT NULL,
        currency varchar(3) NOT NULL CHECK (currency IN ('USD', 'KHR')),
        balance numeric(14, 2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_wallets_user_currency UNIQUE (user_id, currency)
      )
    `);
    // The unique reference is what makes a top-up or purchase happen only once.
    await queryRunner.query(`
      CREATE TABLE wallet_entries (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        wallet_id uuid NOT NULL REFERENCES wallets (id),
        type varchar(10) NOT NULL,
        amount numeric(14, 2) NOT NULL,
        balance_after numeric(14, 2) NOT NULL CHECK (balance_after >= 0),
        reference varchar(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_wallet_entries_reference UNIQUE (wallet_id, type, reference),
        CONSTRAINT ck_wallet_entries_sign CHECK (
          (type = 'TOPUP' AND amount > 0) OR (type = 'SPEND' AND amount < 0)
        )
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_wallet_entries_wallet_id ON wallet_entries (wallet_id, id DESC)',
    );
    await queryRunner.query(`
      CREATE FUNCTION reject_wallet_entry_change() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'wallet_entries is append-only';
      END $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER wallet_entries_append_only BEFORE UPDATE OR DELETE ON wallet_entries
      FOR EACH ROW EXECUTE FUNCTION reject_wallet_entry_change()
    `);
    await queryRunner.query('ALTER TABLE payments ADD COLUMN wallet_id uuid REFERENCES wallets (id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE payments DROP COLUMN wallet_id');
    await queryRunner.query('DROP TABLE wallet_entries');
    await queryRunner.query('DROP FUNCTION reject_wallet_entry_change');
    await queryRunner.query('DROP TABLE wallets');
  }
}
