import { Injectable } from '@nestjs/common';
import { Any, Between, DataSource, In, IsNull } from 'typeorm';
import { User } from '../auth/user.entity.js';
import { Payment } from '../payments/payment.entity.js';
import { Refund } from '../payments/refund.entity.js';
import { WalletEntry } from '../wallets/wallet-entry.entity.js';
import type { Issue } from './compare.js';
import { ReconciliationIssue, ReconciliationRun, type DayTotals } from './reconciliation.entities.js';

const MAX_RUNS = 31;
const MAX_ISSUES = 500;

@Injectable()
export class ReconciliationRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Starts the report for a day, unless another server has. One that failed or
   * was cut off starts again after an hour; force repeats it at once.
   * Returns the attempt number, or null when there is nothing to do.
   */
  async claimRun(reportDate: string, force: boolean): Promise<number | null> {
    const [row] = (await this.dataSource.query(
      `INSERT INTO reconciliation_runs AS r (report_date, status) VALUES ($1, 'RUNNING')
       ON CONFLICT (report_date) DO UPDATE SET
         status = 'RUNNING', attempts = r.attempts + 1, error = NULL,
         -- A retry adds to what the failed attempt already found.
         recovered = CASE WHEN r.status = 'COMPLETED' THEN 0 ELSE r.recovered END,
         new_issues = CASE WHEN r.status = 'COMPLETED' THEN 0 ELSE r.new_issues END,
         started_at = now(), finished_at = NULL
       WHERE (r.status <> 'COMPLETED' AND r.started_at < now() - interval '1 hour')
          OR ($2::boolean AND r.status <> 'RUNNING')
       RETURNING attempts`,
      [reportDate, force],
    )) as { attempts: number }[];
    return row?.attempts ?? null;
  }

  /** The attempt keeps a run that was replaced from overwriting the newer one. */
  async completeRun(reportDate: string, attempts: number, days: DayTotals[]): Promise<void> {
    await this.dataSource.manager.update(
      ReconciliationRun,
      { reportDate, attempts, status: 'RUNNING' },
      { days, status: 'COMPLETED', finishedAt: new Date() },
    );
  }

  /** Saved as it goes, because a payment is only ever recovered once. */
  async addProgress(reportDate: string, recovered: number, newIssues: number): Promise<void> {
    await this.dataSource.query(
      `UPDATE reconciliation_runs
       SET recovered = recovered + $2, new_issues = new_issues + $3 WHERE report_date = $1`,
      [reportDate, recovered, newIssues],
    );
  }

  async failRun(reportDate: string, attempts: number, error: string): Promise<void> {
    await this.dataSource.manager.update(
      ReconciliationRun,
      { reportDate, attempts, status: 'RUNNING' },
      { status: 'FAILED', error: error.slice(0, 255), finishedAt: new Date() },
    );
  }

  findRuns(): Promise<ReconciliationRun[]> {
    return this.dataSource.manager.find(ReconciliationRun, {
      order: { reportDate: 'DESC' },
      take: MAX_RUNS,
    });
  }

  findPayments(tranIds: string[]): Promise<Payment[]> {
    return this.dataSource.manager.findBy(Payment, { tranId: Any(tranIds) });
  }

  findPaidBetween(from: Date, to: Date): Promise<Payment[]> {
    return this.dataSource.manager.findBy(Payment, {
      status: In(['APPROVED', 'REFUNDED']),
      createdAt: Between(from, to),
    });
  }

  /** What each payment added to its wallet, by tran_id. */
  async findCredits(tranIds: string[]): Promise<Map<string, number>> {
    const entries = await this.dataSource.manager.findBy(WalletEntry, {
      type: 'TOPUP',
      reference: Any(tranIds),
    });
    return new Map(entries.map(({ reference, amount }) => [reference, amount]));
  }

  findRefunds(tranIds: string[]): Promise<Refund[]> {
    return this.dataSource.manager.findBy(Refund, { tranId: Any(tranIds) });
  }

  /** Wallets whose balance is not the sum of their ledger. Always empty, or there is a bug. */
  findBrokenWallets(): Promise<{ id: string; balance: string; ledger: string }[]> {
    return this.dataSource.query(`
      SELECT w.id, w.balance, COALESCE(SUM(e.amount), 0) AS ledger
      FROM wallets w LEFT JOIN wallet_entries e ON e.wallet_id = w.id
      GROUP BY w.id HAVING w.balance <> COALESCE(SUM(e.amount), 0)
    `);
  }

  /** Returns whether it is new, or has other numbers than last time. */
  async recordIssue({ type, subject, detail }: Issue): Promise<boolean> {
    const [row] = (await this.dataSource.query(
      `WITH old AS (
         SELECT detail FROM reconciliation_issues WHERE type = $1 AND subject = $2
       )
       INSERT INTO reconciliation_issues AS i (type, subject, detail) VALUES ($1, $2, $3)
       ON CONFLICT (type, subject) DO UPDATE SET
         detail = excluded.detail,
         last_seen_at = now(),
         resolved_at = CASE WHEN i.detail = excluded.detail THEN i.resolved_at END,
         resolved_by = CASE WHEN i.detail = excluded.detail THEN i.resolved_by END,
         note = CASE WHEN i.detail = excluded.detail THEN i.note END
       RETURNING NOT EXISTS (SELECT 1 FROM old WHERE old.detail = $3) AS is_new`,
      [type, subject, detail],
    )) as [{ is_new: boolean }];
    return row.is_new;
  }

  findIssues(includeResolved: boolean): Promise<ReconciliationIssue[]> {
    return this.dataSource.manager.find(ReconciliationIssue, {
      where: includeResolved ? {} : { resolvedAt: IsNull() },
      order: { firstSeenAt: 'DESC' },
      take: MAX_ISSUES,
    });
  }

  findIssue(id: string): Promise<ReconciliationIssue | null> {
    return this.dataSource.manager.findOneBy(ReconciliationIssue, { id });
  }

  /** Only if the issue still says what the admin looked at. */
  async resolveIssue(
    id: string,
    detail: string,
    note: string,
    resolvedBy: string | null,
  ): Promise<boolean> {
    const result = await this.dataSource.manager.update(
      ReconciliationIssue,
      { id, detail, resolvedAt: IsNull() },
      { resolvedAt: new Date(), resolvedBy, note },
    );
    return (result.affected ?? 0) > 0;
  }

  async findAdminEmails(): Promise<string[]> {
    const admins = await this.dataSource.manager.findBy(User, { role: 'ADMIN' });
    return admins.filter(({ emailVerifiedAt }) => emailVerifiedAt).map(({ email }) => email);
  }
}
