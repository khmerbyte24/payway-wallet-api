import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { BackgroundTasks } from '../common/background-tasks.js';
import { MailService } from '../mail/mail.service.js';
import type { Payment } from '../payments/payment.model.js';
import { PaymentsRepository } from '../payments/payments.repository.js';
import { PaywayClient } from '../payway/payway.client.js';
import type { ListedTransaction } from '../payway/payway.types.js';
import {
  findIssues,
  hasSameAmount,
  isPaid,
  isSettled,
  totalPerDay,
  type Issue,
  type Movement,
} from './compare.js';
import { cambodianDay, splitIntoWindows, startOfDay, type DayWindow } from './days.js';
import { failedRunMail, newIssuesMail } from './reconciliation-mails.js';
import type { ReconciliationIssue, ReconciliationRun } from './reconciliation.models.js';
import { ReconciliationRepository } from './reconciliation.repository.js';

/**
 * PayWay lists a payment under the day it was created, and it can be refunded
 * for 30 days after that. So every report looks at all of those days again.
 */
const DAYS_COVERED = 31;
/** Around midnight, PayWay may have stored a payment under the day next to ours. */
const DAY_EDGE_MS = 5 * 60_000;
/** Attempts are an hour apart. Admins hear about it on the 3rd, then daily. */
const ALERT_ON_ATTEMPT = 3;
const ALERT_AGAIN_AFTER = 24;

interface WindowResult {
  issues: Issue[];
  recovered: number;
  payway: Movement[];
  ours: Movement[];
}

/** Compares our payments and refunds with PayWay's own list. */
@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly repository: ReconciliationRepository,
    private readonly payments: PaymentsRepository,
    private readonly payway: PaywayClient,
    private readonly mail: MailService,
    private readonly tasks: BackgroundTasks,
  ) {}

  /** Reports on yesterday, if no server has yet. */
  async runDaily(): Promise<void> {
    const reportDate = cambodianDay(new Date(), -1);
    const attempt = await this.repository.claimRun(reportDate, false);
    if (attempt !== null) await this.run(reportDate, attempt);
  }

  /** Repeats yesterday's report in the background. */
  async startNow(): Promise<void> {
    const reportDate = cambodianDay(new Date(), -1);
    const attempt = await this.repository.claimRun(reportDate, true);
    if (attempt === null) throw new ConflictException('This report is already running');
    this.tasks.run('Reconciliation', () => this.run(reportDate, attempt));
  }

  listRuns(): Promise<ReconciliationRun[]> {
    return this.repository.findRuns();
  }

  listIssues(includeResolved: boolean): Promise<ReconciliationIssue[]> {
    return this.repository.findIssues(includeResolved);
  }

  async resolveIssue(
    uid: string,
    detail: string,
    note: string,
    resolverUid: string | null,
  ): Promise<ReconciliationIssue> {
    const isResolved = await this.repository.resolveIssue(uid, detail, note, resolverUid);
    const issue = await this.repository.findIssue(uid);
    if (!issue) throw new NotFoundException(`Issue ${uid} was not found`);
    if (!isResolved) throw new ConflictException(
        issue.resolved_at ? 'This issue is already resolved' : 'This issue changed, read it again',
      );
    return issue;
  }

  /**
   * Every window is compared, also after another one failed, and its findings
   * are stored right away. The report only completes when all of them worked.
   */
  private async run(reportDate: string, attempt: number): Promise<void> {
    const windows: WindowResult[] = [];
    const errors: string[] = [];
    let newIssues = 0;
    const step = async (work: () => Promise<number>): Promise<void> => {
      try {
        newIssues += await work();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `A step of reconciling ${reportDate} failed: ${message}`,
          error instanceof Error ? error.stack : undefined,
        );
        errors.push(message);
      }
    };

    for (const window of splitIntoWindows(reportDate, DAYS_COVERED)) {
      await step(async () => {
        const result = await this.compareWindow(window);
        windows.push(result);
        return this.store(reportDate, result.recovered, result.issues);
      });
    }
    await step(async () => this.store(reportDate, 0, await this.checkLedger()));

    if (newIssues > 0) await this.tellAdmins(newIssuesMail(reportDate, newIssues));
    if (errors.length > 0) return this.fail(reportDate, attempt, errors);
    await this.repository.completeRun(
      reportDate,
      attempt,
      totalPerDay(
        windows.flatMap(({ payway }) => payway),
        windows.flatMap(({ ours }) => ours),
      ),
    );
    this.logger.log(`Reconciled up to ${reportDate}: ${newIssues} new issues`);
  }

  /** Returns how many of the issues are new. */
  private async store(reportDate: string, recovered: number, issues: Issue[]): Promise<number> {
    let newIssues = 0;
    for (const issue of issues) {
      if (await this.repository.recordIssue(issue)) newIssues += 1;
    }
    await this.repository.addProgress(reportDate, recovered, newIssues);
    return newIssues;
  }

  private async fail(reportDate: string, attempt: number, errors: string[]): Promise<void> {
    const reason = `${errors.length} steps failed: ${errors[0]}`;
    this.logger.error(`Reconciliation of ${reportDate}: ${reason}`);
    await this.repository.failRun(reportDate, attempt, reason);
    if (attempt % ALERT_AGAIN_AFTER === ALERT_ON_ATTEMPT) {
      await this.tellAdmins(failedRunMail(reportDate));
    }
  }

  private async compareWindow(window: DayWindow): Promise<WindowResult> {
    const listed = await this.payway.listPaidTransactions(window.from, window.to);
    const tranIds = listed.map(({ tranId }) => tranId);
    const recovered = await this.sync(listed, await this.repository.findPayments(tranIds));

    const payments = byTranId(await this.repository.findPayments(tranIds));
    const credits = await this.repository.findCredits(tranIds);
    const refunds = Map.groupBy(
      await this.repository.findRefunds(tranIds),
      ({ tran_id }) => tran_id,
    );
    const missing = await this.findMissing(window, new Set(tranIds));

    return {
      recovered,
      issues: [
        ...listed.flatMap((transaction) =>
          findIssues(
            transaction,
            payments.get(transaction.tranId),
            refunds.get(transaction.tranId) ?? [],
            credits.get(transaction.tranId) ?? 0,
          ),
        ),
        ...missing.map(describeMissing),
      ],
      payway: listed.map((transaction) => ({
        day: transaction.day,
        currency: transaction.originalCurrency,
        amount: transaction.originalAmount,
        refunded: transaction.refundedAmount,
      })),
      ours: [
        // Under PayWay's day, so that midnight does not split a pair.
        ...listed.flatMap(({ tranId, day }) => {
          const payment = payments.get(tranId);
          return payment && isPaid(payment) ? [toMovement(payment, day)] : [];
        }),
        ...missing.map((payment) => toMovement(payment, cambodianDay(payment.created_at))),
      ],
    };
  }

  /**
   * Stores what PayWay confirmed and we missed, the same way a callback would.
   * Returns how many paid payments we had missed.
   */
  private async sync(listed: ListedTransaction[], payments: Payment[]): Promise<number> {
    const stored = byTranId(payments);
    let recovered = 0;
    for (const transaction of listed) {
      const payment = stored.get(transaction.tranId);
      if (!payment || !hasSameAmount(transaction, payment)) continue;
      const isCurrent = isPaid(payment) && transaction.refundedAmount <= payment.refunded_amount;
      if (isCurrent) continue;
      const hasChanged = await this.payments.applyVerified(transaction.tranId, transaction);
      if (hasChanged && !isPaid(payment)) {
        recovered += 1;
        this.logger.warn(`Payment ${transaction.tranId} was paid but missed; it is now ${transaction.status}`);
      }
    }
    return recovered;
  }

  private async findMissing(window: DayWindow, known: Set<string>): Promise<Payment[]> {
    const from = startOfDay(window.from).getTime() + DAY_EDGE_MS;
    const to = startOfDay(cambodianDay(startOfDay(window.to), 1)).getTime() - DAY_EDGE_MS;
    const paid = await this.repository.findPaidBetween(new Date(from), new Date(to));
    return paid.filter(({ tran_id, updated_at }) => !known.has(tran_id) && isSettled(updated_at));
  }

  private async checkLedger(): Promise<Issue[]> {
    const wallets = await this.repository.findBrokenWallets();
    return wallets.map(({ uid, balance, ledger }) => ({
      type: 'LEDGER_MISMATCH',
      subject: uid,
      detail: `The balance is ${balance}, the ledger adds up to ${ledger}`,
    }));
  }

  private async tellAdmins(content: { subject: string; text: string }): Promise<void> {
    const emails = await this.repository.findAdminEmails();
    if (emails.length === 0) this.logger.error(`No verified admin to tell: ${content.subject}`);
    for (const to of emails) this.mail.send({ to, ...content });
  }
}

function byTranId(payments: Payment[]): Map<string, Payment> {
  return new Map(payments.map((payment) => [payment.tran_id, payment]));
}

function toMovement(payment: Payment, day: string): Movement {
  const { currency, amount, refunded_amount } = payment;
  return { day, currency, amount, refunded: refunded_amount };
}

function describeMissing({ tran_id, status, amount, currency }: Payment): Issue {
  return {
    type: 'MISSING_AT_PAYWAY',
    subject: tran_id,
    detail: `${status} here for ${amount} ${currency}, but PayWay does not list it as paid`,
  };
}
