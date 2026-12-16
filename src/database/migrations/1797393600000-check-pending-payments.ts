import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CheckPendingPayments1797393600000 implements MigrationInterface {
  name = 'CheckPendingPayments1797393600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE payments
        ADD COLUMN last_checked_at timestamptz,
        DROP CONSTRAINT payments_status_check,
        ADD CONSTRAINT payments_status_check CHECK (
          status IN (
            'PENDING', 'APPROVED', 'DECLINED', 'REFUNDED', 'CANCELLED', 'FAILED', 'EXPIRED'
          )
        )
    `);
    await queryRunner.query(
      `CREATE INDEX idx_payments_pending ON payments (created_at) WHERE status = 'PENDING'`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_payments_pending');
    await queryRunner.query(`UPDATE payments SET status = 'PENDING' WHERE status = 'EXPIRED'`);
    await queryRunner.query(`
      ALTER TABLE payments
        DROP COLUMN last_checked_at,
        DROP CONSTRAINT payments_status_check,
        ADD CONSTRAINT payments_status_check CHECK (
          status IN ('PENDING', 'APPROVED', 'DECLINED', 'REFUNDED', 'CANCELLED', 'FAILED')
        )
    `);
  }
}
