import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsers1797400800000 implements MigrationInterface {
  name = 'CreateUsers1797400800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(254) NOT NULL CHECK (email = lower(email)),
        password_hash varchar(200) NOT NULL,
        role varchar(10) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_users_email UNIQUE (email)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE sessions (
        token_hash char(64) PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query('CREATE INDEX idx_sessions_user_id ON sessions (user_id)');
    // Fails on purpose if a wallet belongs to nobody in users: its money needs an owner.
    await queryRunner.query(`
      ALTER TABLE wallets
        ALTER COLUMN user_id TYPE uuid USING user_id::uuid,
        ADD CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users (id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE wallets
        DROP CONSTRAINT fk_wallets_user,
        ALTER COLUMN user_id TYPE varchar(64)
    `);
    await queryRunner.query('DROP TABLE sessions');
    await queryRunner.query('DROP TABLE users');
  }
}
