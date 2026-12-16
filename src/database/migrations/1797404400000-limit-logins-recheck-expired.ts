import type { MigrationInterface, QueryRunner } from 'typeorm';

export class LimitLoginsRecheckExpired1797404400000 implements MigrationInterface {
  name = 'LimitLoginsRecheckExpired1797404400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Not tied to users: unknown emails are counted too, so the limit does not
    // reveal which emails have an account.
    await queryRunner.query(`
      CREATE TABLE login_attempts (
        email varchar(254) PRIMARY KEY,
        count integer NOT NULL,
        started_at timestamptz NOT NULL
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_login_attempts_started_at ON login_attempts (started_at)',
    );
    await queryRunner.query('DROP INDEX idx_payments_pending');
    await queryRunner.query(`
      CREATE INDEX idx_payments_unsettled ON payments (created_at)
      WHERE status IN ('PENDING', 'EXPIRED')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_payments_unsettled');
    await queryRunner.query(
      `CREATE INDEX idx_payments_pending ON payments (created_at) WHERE status = 'PENDING'`,
    );
    await queryRunner.query('DROP TABLE login_attempts');
  }
}
