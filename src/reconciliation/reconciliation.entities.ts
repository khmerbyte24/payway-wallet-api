import { Column, Entity, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

export const ISSUE_TYPES = [
  'UNKNOWN_PAYMENT',
  'NOT_APPROVED',
  'AMOUNT_MISMATCH',
  'REFUND_MISMATCH',
  'MISSING_AT_PAYWAY',
  'LEDGER_MISMATCH',
] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const RUN_STATUSES = ['RUNNING', 'COMPLETED', 'FAILED'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface SideTotals {
  count: number;
  amount: number;
  refunded: number;
}

export interface DayTotals {
  date: string;
  currency: string;
  payway: SideTotals;
  ours: SideTotals;
}

/** One report per Cambodian day. Repeating it replaces its result. */
@Entity('reconciliation_runs')
export class ReconciliationRun {
  /** The last day it covers. */
  @PrimaryColumn({ name: 'report_date', type: 'date' })
  reportDate!: string;

  @Column({ type: 'varchar', length: 10 })
  status!: RunStatus;

  @Column({ type: 'jsonb' })
  days!: DayTotals[];

  /** Paid payments that everything else had missed, now paid here and credited. */
  @Column({ type: 'integer' })
  recovered!: number;

  @Column({ name: 'new_issues', type: 'integer' })
  newIssues!: number;

  @Column({ type: 'integer' })
  attempts!: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  error!: string | null;

  @Column({ name: 'started_at', type: 'timestamptz' })
  startedAt!: Date;

  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;
}

/** A difference that a person has to look at. */
@Entity('reconciliation_issues')
export class ReconciliationIssue {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 20 })
  type!: IssueType;

  /** The PayWay tran_id, or the wallet ID for LEDGER_MISMATCH. */
  @Column({ type: 'varchar', length: 64 })
  subject!: string;

  @Column({ type: 'text' })
  detail!: string;

  @Column({ name: 'first_seen_at', type: 'timestamptz' })
  firstSeenAt!: Date;

  @Column({ name: 'last_seen_at', type: 'timestamptz' })
  lastSeenAt!: Date;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  /** The admin, or null when it was the API key. */
  @Column({ name: 'resolved_by', type: 'uuid', nullable: true })
  resolvedBy!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note!: string | null;
}
