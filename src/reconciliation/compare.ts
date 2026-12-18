import { addMoney, isSameAmount } from '../common/money.js';
import type { Payment } from '../payments/payment.model.js';
import type { Refund } from '../payments/refund.model.js';
import type { ListedTransaction } from '../payway/payway.types.js';
import type { DayTotals, IssueType, SideTotals } from './reconciliation.models.js';

export interface Issue {
  type: IssueType;
  subject: string;
  /** Holds the numbers: when they change, a resolved issue opens again. */
  detail: string;
}

/** Changes this fresh may be newer than PayWay's list. The next report covers them. */
const SETTLING_MS = 10 * 60_000;

export const isPaid = ({ status }: Payment): boolean =>
  status === 'APPROVED' || status === 'REFUNDED';

export const isSettled = (updatedAt: Date): boolean =>
  Date.now() - updatedAt.getTime() > SETTLING_MS;

export const hasSameAmount = (listed: ListedTransaction, payment: Payment): boolean =>
  isSameAmount(listed.originalAmount, payment.amount) &&
  listed.originalCurrency === payment.currency;

/**
 * Compares one transaction that was paid at PayWay with what we stored.
 * credited: what its TOPUP added to the wallet, 0 if there is none.
 */
export function findIssues(
  listed: ListedTransaction,
  payment: Payment | undefined,
  refunds: Refund[],
  credited: number,
): Issue[] {
  const issue = (type: IssueType, detail: string): Issue[] => [
    { type, subject: listed.tranId, detail },
  ];
  const paid = `${listed.originalAmount} ${listed.originalCurrency}`;

  if (!payment) return issue('UNKNOWN_PAYMENT', `PayWay received ${paid}, not recorded here`);
  if (!hasSameAmount(listed, payment)) {
    return issue(
      'AMOUNT_MISMATCH',
      `PayWay has ${paid}, here it is ${payment.amount} ${payment.currency}`,
    );
  }
  if (!isPaid(payment)) {
    return issue('NOT_APPROVED', `PayWay received ${paid}, here it is ${payment.status}`);
  }
  if (isRefundExplained(listed.refundedAmount, payment, refunds, credited)) return [];
  return issue(
    'REFUND_MISMATCH',
    `PayWay refunded ${listed.refundedAmount}, this API refunded ${sum(refunds, ['SUCCEEDED'])}` +
      (payment.wallet_uid
        ? `; wallet ${payment.wallet_uid} was credited ${credited} of ${payment.amount}`
        : ''),
  );
}

function isRefundExplained(
  atPayway: number,
  payment: Payment,
  refunds: Refund[],
  credited: number,
): boolean {
  if (!refunds.every(({ updated_at }) => isSettled(updated_at))) return true;
  const succeeded = sum(refunds, ['SUCCEEDED']);
  // No wallet to correct, so refunding an order in the PayWay portal is fine.
  if (!payment.wallet_uid && atPayway >= succeeded) return true;
  // Money refunded before we saw the payment was never credited.
  const notCredited = payment.wallet_uid ? addMoney(payment.amount, -credited) : 0;
  return (
    isSameAmount(atPayway, addMoney(notCredited, succeeded)) ||
    isSameAmount(atPayway, addMoney(notCredited, sum(refunds, ['SUCCEEDED', 'PROCESSING'])))
  );
}

function sum(refunds: Refund[], statuses: Refund['status'][]): number {
  return refunds
    .filter(({ status }) => statuses.includes(status))
    .reduce((total, { amount }) => addMoney(total, amount), 0);
}

export interface Movement {
  day: string;
  currency: string;
  amount: number;
  refunded: number;
}

/** Totals per day and currency, oldest first. */
export function totalPerDay(payway: Movement[], ours: Movement[]): DayTotals[] {
  const keyOf = ({ day, currency }: Movement) => `${day} ${currency}`;
  const keys = [...new Set([...payway, ...ours].map(keyOf))].sort();
  const paywayByKey = Map.groupBy(payway, keyOf);
  const oursByKey = Map.groupBy(ours, keyOf);
  return keys.map((key) => {
    const [date, currency] = key.split(' ') as [string, string];
    return {
      date,
      currency,
      payway: total(paywayByKey.get(key) ?? []),
      ours: total(oursByKey.get(key) ?? []),
    };
  });
}

function total(movements: Movement[]): SideTotals {
  return movements.reduce(
    (sums, { amount, refunded }) => ({
      count: sums.count + 1,
      amount: addMoney(sums.amount, amount),
      refunded: addMoney(sums.refunded, refunded),
    }),
    { count: 0, amount: 0, refunded: 0 },
  );
}
