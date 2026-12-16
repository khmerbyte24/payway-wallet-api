import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePayments1797379200000 implements MigrationInterface {
  name = 'CreatePayments1797379200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE payments (
        tran_id varchar(20) PRIMARY KEY,
        order_id varchar(64) NOT NULL,
        amount numeric(14, 2) NOT NULL CHECK (amount > 0),
        currency varchar(3) NOT NULL CHECK (currency IN ('USD', 'KHR')),
        payment_option varchar(20) NOT NULL,
        status varchar(10) NOT NULL CHECK (
          status IN ('PENDING', 'APPROVED', 'DECLINED', 'REFUNDED', 'CANCELLED', 'FAILED')
        ),
        qr_string text,
        deeplink text,
        approval_code varchar(50),
        paid_amount numeric(14, 2),
        paid_currency varchar(3),
        refunded_amount numeric(14, 2) NOT NULL DEFAULT 0,
        expires_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query('CREATE INDEX idx_payments_order_id ON payments (order_id)');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE payments');
  }
}
