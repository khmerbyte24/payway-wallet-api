import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { numericTransformer } from '../database/numeric.js';
import type { Currency, PaymentOption } from '../payway/payway.types.js';

/**
 * FAILED: PayWay never gave us a QR, so the customer had nothing to pay.
 * EXPIRED: the QR ran out unpaid.
 */
export const PAYMENT_STATUSES = [
  'PENDING',
  'APPROVED',
  'DECLINED',
  'REFUNDED',
  'CANCELLED',
  'FAILED',
  'EXPIRED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

@Entity('payments')
export class Payment {
  @PrimaryColumn({ name: 'tran_id', type: 'varchar', length: 20 })
  tranId!: string;

  @Index('idx_payments_order_id')
  @Column({ name: 'order_id', type: 'varchar', length: 64 })
  orderId!: string;

  /** The wallet this payment tops up, or null for an ordinary order. */
  @Column({ name: 'wallet_id', type: 'uuid', nullable: true })
  walletId!: string | null;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  amount!: number;

  @Column({ type: 'varchar', length: 3 })
  currency!: Currency;

  @Column({ name: 'payment_option', type: 'varchar', length: 20 })
  paymentOption!: PaymentOption;

  @Column({ type: 'varchar', length: 10 })
  status!: PaymentStatus;

  @Column({ name: 'qr_string', type: 'text', nullable: true })
  qrString!: string | null;

  @Column({ type: 'text', nullable: true })
  deeplink!: string | null;

  @Column({ name: 'approval_code', type: 'varchar', length: 50, nullable: true })
  approvalCode!: string | null;

  @Column({
    name: 'paid_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  paidAmount!: number | null;

  @Column({ name: 'paid_currency', type: 'varchar', length: 3, nullable: true })
  paidCurrency!: string | null;

  @Column({
    name: 'refunded_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  refundedAmount!: number;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  /** When the pending payments job last asked PayWay about this payment. */
  @Column({ name: 'last_checked_at', type: 'timestamptz', nullable: true })
  lastCheckedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
