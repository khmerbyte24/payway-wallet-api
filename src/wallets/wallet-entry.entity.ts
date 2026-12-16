import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { numericTransformer } from '../database/numeric.js';

/**
 * REFUND: money going back to the customer's bank.
 * REVERSAL: a REFUND undone, because PayWay did not refund it.
 */
export const ENTRY_TYPES = ['TOPUP', 'SPEND', 'REFUND', 'REVERSAL'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** One ledger line. The database refuses to update or delete these. */
@Entity('wallet_entries')
@Unique('uq_wallet_entries_reference', ['walletId', 'type', 'reference'])
export class WalletEntry {
  // bigint, which node-postgres returns as a string
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'ALWAYS' })
  id!: string;

  @Column({ name: 'wallet_id', type: 'uuid' })
  walletId!: string;

  @Column({ type: 'varchar', length: 10 })
  type!: EntryType;

  /** Positive for money in, negative for money out. */
  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: numericTransformer })
  amount!: number;

  @Column({
    name: 'balance_after',
    type: 'numeric',
    precision: 14,
    scale: 2,
    transformer: numericTransformer,
  })
  balanceAfter!: number;

  /** PayWay tran_id for a TOPUP, your purchase ID for a SPEND, otherwise the refund ID. */
  @Column({ type: 'varchar', length: 64 })
  reference!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
