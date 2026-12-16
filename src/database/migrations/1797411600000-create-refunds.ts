import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRefunds1797411600000 implements MigrationInterface {
  name = 'CreateRefunds1797411600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE refunds (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tran_id varchar(20) NOT NULL REFERENCES payments (tran_id),
        reference varchar(64) NOT NULL,
        amount numeric(14, 2) NOT NULL CHECK (amount > 0),
        refunded_before numeric(14, 2) NOT NULL CHECK (refunded_before >= 0),
        status varchar(10) NOT NULL CHECK (status IN ('PROCESSING', 'SUCCEEDED', 'FAILED')),
        reason varchar(255),
        requested_by uuid REFERENCES users (id),
        failure_code varchar(20),
        failure_message varchar(255),
        last_checked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_refunds_reference UNIQUE (tran_id, reference)
      )
    `);
    // PayWay only reports a total per payment, so two refunds of one payment with
    // unknown results could not be told apart. This also speeds up the job.
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_refunds_processing ON refunds (tran_id) WHERE status = 'PROCESSING'`,
    );
    await queryRunner.query('ALTER TABLE wallet_entries DROP CONSTRAINT ck_wallet_entries_sign');
    await queryRunner.query(`
      ALTER TABLE wallet_entries ADD CONSTRAINT ck_wallet_entries_sign CHECK (
        (type IN ('TOPUP', 'REVERSAL') AND amount > 0) OR (type IN ('SPEND', 'REFUND') AND amount < 0)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE wallet_entries DROP CONSTRAINT ck_wallet_entries_sign');
    await queryRunner.query(`
      ALTER TABLE wallet_entries ADD CONSTRAINT ck_wallet_entries_sign CHECK (
        (type = 'TOPUP' AND amount > 0) OR (type = 'SPEND' AND amount < 0)
      )
    `);
    await queryRunner.query('DROP TABLE refunds');
  }
}
