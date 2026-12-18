import type {
  ReconciliationIssue as IssueRow,
  ReconciliationRun as RunRow,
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
  reportDate: string;
  status: RunStatus;
  days: DayTotals[];
  /** Paid payments that everything else had missed, now paid here and credited. */
  recovered: number;
  newIssues: number;
  attempts: number;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

/** A difference that a person has to look at. */
export interface ReconciliationIssue {
  id: string;
  type: IssueType;
  /** The PayWay tran_id, or the wallet ID for LEDGER_MISMATCH. */
  subject: string;
  detail: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  resolvedAt: Date | null;
  /** The admin, or null when it was the API key. */
  resolvedBy: string | null;
  note: string | null;
}

/** A date column comes back as midnight UTC of that day. */
export const toRun = (row: RunRow): ReconciliationRun => ({
  ...row,
  reportDate: row.reportDate.toISOString().slice(0, 10),
  status: row.status as RunStatus,
  // Only ever written by this app, as DayTotals[].
  days: row.days as unknown as DayTotals[],
});

export const toIssue = (row: IssueRow): ReconciliationIssue => ({
  ...row,
  type: row.type as IssueType,
});
