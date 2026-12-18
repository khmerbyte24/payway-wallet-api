import type {
  reconciliation_issues,
  reconciliation_runs,
} from '../generated/prisma/client.js';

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
export interface ReconciliationRun {
  /** The last day it covers, as YYYY-MM-DD. */
  report_date: string;
  status: RunStatus;
  days: DayTotals[];
  /** Paid payments that everything else had missed, now paid here and credited. */
  recovered: number;
  new_issues: number;
  attempts: number;
  error: string | null;
  started_at: Date;
  finished_at: Date | null;
}

/** A difference that a person has to look at. */
export interface ReconciliationIssue {
  uid: string;
  type: IssueType;
  /** The PayWay tran_id, or the wallet uid for LEDGER_MISMATCH. */
  subject: string;
  detail: string;
  first_seen_at: Date;
  last_seen_at: Date;
  resolved_at: Date | null;
  /** The admin, or null when it was the API key. */
  resolver_uid: string | null;
  note: string | null;
}

/** A date column comes back as midnight UTC of that day. */
export const toRun = (row: reconciliation_runs): ReconciliationRun => ({
  ...row,
  report_date: row.report_date.toISOString().slice(0, 10),
  status: row.status as RunStatus,
  // Only ever written by this app, as DayTotals[].
  days: row.days as unknown as DayTotals[],
});

export const toIssue = (row: reconciliation_issues): ReconciliationIssue => ({
  ...row,
  type: row.type as IssueType,
});
