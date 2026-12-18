import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { BAKONG_KHQR } from '../payments/payment-options.js';
import { toPayment, type Payment } from '../payments/payment.model.js';
import { toRefund, type Refund } from '../payments/refund.model.js';
import { toNumber } from '../database/numeric.js';
import type { Issue } from './compare.js';
import {
  toIssue,
  toRun,
  type DayTotals,
  type ReconciliationIssue,
  type ReconciliationRun,
} from './reconciliation.models.js';

const MAX_RUNS = 31;
const MAX_ISSUES = 500;

/** A YYYY-MM-DD day, as Prisma passes a date column: midnight UTC. */
const asDate = (day: string): Date => new Date(`${day}T00:00:00Z`);

@Injectable()
export class ReconciliationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Starts the report for a day, unless another server has. One that failed or
   * was cut off starts again after an hour; force repeats it at once.
   * Returns the attempt number, or null when there is nothing to do.
   */
  async claimRun(reportDate: string, force: boolean): Promise<number | null> {
    const [row] = await this.prisma.$queryRaw<{ attempts: number }[]>`
      INSERT INTO reconciliation_runs AS r (report_date, status) VALUES (${reportDate}::date, 'RUNNING')
      ON CONFLICT (report_date) DO UPDATE SET
        status = 'RUNNING', attempts = r.attempts + 1, error = NULL,
        -- A retry adds to what the failed attempt already found.
        recovered = CASE WHEN r.status = 'COMPLETED' THEN 0 ELSE r.recovered END,
        new_issues = CASE WHEN r.status = 'COMPLETED' THEN 0 ELSE r.new_issues END,
        started_at = now(), finished_at = NULL
      WHERE (r.status <> 'COMPLETED' AND r.started_at < now() - interval '1 hour')
         OR (${force}::boolean AND r.status <> 'RUNNING')
      RETURNING attempts`;
    return row?.attempts ?? null;
  }

  /** The attempt keeps a run that was replaced from overwriting the newer one. */
  async completeRun(reportDate: string, attempts: number, days: DayTotals[]): Promise<void> {
    await this.prisma.reconciliation_runs.updateMany({
      where: { report_date: asDate(reportDate), attempts, status: 'RUNNING' },
      data: { days: days as object[], status: 'COMPLETED', finished_at: new Date() },
    });
  }

  /** Saved as it goes, because a payment is only ever recovered once. */
  async addProgress(reportDate: string, recovered: number, newIssues: number): Promise<void> {
    await this.prisma.reconciliation_runs.updateMany({
      where: { report_date: asDate(reportDate) },
      data: { recovered: { increment: recovered }, new_issues: { increment: newIssues } },
    });
  }

  async failRun(reportDate: string, attempts: number, error: string): Promise<void> {
    await this.prisma.reconciliation_runs.updateMany({
      where: { report_date: asDate(reportDate), attempts, status: 'RUNNING' },
      data: { status: 'FAILED', error: error.slice(0, 255), finished_at: new Date() },
    });
  }

  async findRuns(): Promise<ReconciliationRun[]> {
    const rows = await this.prisma.reconciliation_runs.findMany({
      orderBy: { report_date: 'desc' },
      take: MAX_RUNS,
    });
    return rows.map(toRun);
  }

  async findPayments(tranIds: string[]): Promise<Payment[]> {
    const rows = await this.prisma.payments.findMany({ where: { tran_id: { in: tranIds } } });
    return rows.map(toPayment);
  }

  /** Only PayWay payments: bakong_khqr payments never appear in PayWay's list. */
  async findPaidBetween(from: Date, to: Date): Promise<Payment[]> {
    const rows = await this.prisma.payments.findMany({
      where: {
        status: { in: ['APPROVED', 'REFUNDED'] },
        created_at: { gte: from, lte: to },
        payment_option: { not: BAKONG_KHQR },
      },
    });
    return rows.map(toPayment);
  }

  /** What each payment added to its wallet, by tran_id. */
  async findCredits(tranIds: string[]): Promise<Map<string, number>> {
    const entries = await this.prisma.wallet_entries.findMany({
      where: { type: 'TOPUP', reference: { in: tranIds } },
    });
    return new Map(entries.map(({ reference, amount }) => [reference, toNumber(amount)]));
  }

  async findRefunds(tranIds: string[]): Promise<Refund[]> {
    const rows = await this.prisma.refunds.findMany({ where: { tran_id: { in: tranIds } } });
    return rows.map(toRefund);
  }

  /**
   * Wallets whose balance is not the sum of their ledger. Always empty, or there
   * is a bug. The amounts are as Postgres writes them, for the issue's detail.
   */
  findBrokenWallets(): Promise<{ uid: string; balance: string; ledger: string }[]> {
    return this.prisma.$queryRaw`
      SELECT w.uid::text, w.balance::text, COALESCE(SUM(e.amount), 0)::text AS ledger
      FROM wallets w LEFT JOIN wallet_entries e ON e.wallet_uid = w.uid
      GROUP BY w.uid HAVING w.balance <> COALESCE(SUM(e.amount), 0)`;
  }

  /** Returns whether it is new, or has other numbers than last time. */
  async recordIssue({ type, subject, detail }: Issue): Promise<boolean> {
    const [row] = await this.prisma.$queryRaw<[{ is_new: boolean }]>`
      WITH old AS (
        SELECT detail FROM reconciliation_issues WHERE type = ${type} AND subject = ${subject}
      )
      INSERT INTO reconciliation_issues AS i (type, subject, detail)
      VALUES (${type}, ${subject}, ${detail})
      ON CONFLICT (type, subject) DO UPDATE SET
        detail = excluded.detail,
        last_seen_at = now(),
        resolved_at = CASE WHEN i.detail = excluded.detail THEN i.resolved_at END,
        resolver_uid = CASE WHEN i.detail = excluded.detail THEN i.resolver_uid END,
        note = CASE WHEN i.detail = excluded.detail THEN i.note END
      RETURNING NOT EXISTS (SELECT 1 FROM old WHERE old.detail = ${detail}) AS is_new`;
    return row.is_new;
  }

  async findIssues(includeResolved: boolean): Promise<ReconciliationIssue[]> {
    const rows = await this.prisma.reconciliation_issues.findMany({
      where: includeResolved ? {} : { resolved_at: null },
      orderBy: { first_seen_at: 'desc' },
      take: MAX_ISSUES,
    });
    return rows.map(toIssue);
  }

  async findIssue(uid: string): Promise<ReconciliationIssue | null> {
    const row = await this.prisma.reconciliation_issues.findUnique({ where: { uid } });
    return row && toIssue(row);
  }

  /** Only if the issue still says what the admin looked at. */
  async resolveIssue(
    uid: string,
    detail: string,
    note: string,
    resolverUid: string | null,
  ): Promise<boolean> {
    const { count } = await this.prisma.reconciliation_issues.updateMany({
      where: { uid, detail, resolved_at: null },
      data: { resolved_at: new Date(), resolver_uid: resolverUid, note },
    });
    return count > 0;
  }

  async findAdminEmails(): Promise<string[]> {
    const admins = await this.prisma.users.findMany({
      where: { role: 'ADMIN', email_verified_at: { not: null } },
      select: { email: true },
    });
    return admins.map(({ email }) => email);
  }
}
