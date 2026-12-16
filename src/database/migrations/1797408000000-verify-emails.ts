import type { MigrationInterface, QueryRunner } from 'typeorm';

export class VerifyEmails1797408000000 implements MigrationInterface {
  name = 'VerifyEmails1797408000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN email_verified_at timestamptz');
    // Accounts made before this have to prove their email too.
    await queryRunner.query('DELETE FROM sessions');
    await queryRunner.query(`
      CREATE TABLE email_codes (
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        purpose varchar(20) NOT NULL CHECK (purpose IN ('VERIFY_EMAIL', 'RESET_PASSWORD')),
        code_hash char(64) NOT NULL,
        expires_at timestamptz NOT NULL,
        sent_at timestamptz NOT NULL,
        day_started_at timestamptz NOT NULL,
        sent_that_day integer NOT NULL,
        PRIMARY KEY (user_id, purpose)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE email_codes');
    await queryRunner.query('ALTER TABLE users DROP COLUMN email_verified_at');
  }
}
