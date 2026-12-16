import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateReconciliation1797415200000 implements MigrationInterface {
  name = 'CreateReconciliation1797415200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE reconciliation_runs (
        report_date date PRIMARY KEY,
        status varchar(10) NOT NULL CHECK (status IN ('RUNNING', 'COMPLETED', 'FAILED')),
        days jsonb NOT NULL DEFAULT '[]',
        recovered integer NOT NULL DEFAULT 0,
        new_issues integer NOT NULL DEFAULT 0,
        attempts integer NOT NULL DEFAULT 1,
        error varchar(255),
        started_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz
      )
    `);
    await queryRunner.query(`
      CREATE TABLE reconciliation_issues (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        type varchar(20) NOT NULL,
        subject varchar(64) NOT NULL,
        detail text NOT NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        resolved_at timestamptz,
        resolved_by uuid REFERENCES users (id),
        note varchar(500),
        CONSTRAINT uq_reconciliation_issues UNIQUE (type, subject)
      )
    `);
    await queryRunner.query('CREATE INDEX idx_payments_created_at ON payments (created_at)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_payments_created_at');
    await queryRunner.query('DROP TABLE reconciliation_issues');
    await queryRunner.query('DROP TABLE reconciliation_runs');
  }
}
