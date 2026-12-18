import { describe, expect, it } from 'vitest';
import type { ListedTransaction } from '../payway/payway.types.js';
import type { Payment } from '../payments/payment.model.js';
import type { Refund } from '../payments/refund.model.js';
import { findIssues } from './compare.js';

const LONG_AGO = new Date('2026-01-01');
const listed = (values: Partial<ListedTransaction> = {}) =>
  ({
    tranId: 'T1', day: '2026-01-01', status: 'APPROVED', originalAmount: 10,
    originalCurrency: 'USD', refundedAmount: 0, ...values,
  }) as ListedTransaction;
const payment = (values: Partial<Payment> = {}) =>
  ({
    tran_id: 'T1', wallet_uid: 'W1', amount: 10, currency: 'USD', status: 'APPROVED',
    refunded_amount: 0, updated_at: LONG_AGO, ...values,
  }) as Payment;
const refund = (amount: number, status = 'SUCCEEDED', updated_at = LONG_AGO) =>
  ({ tran_id: 'T1', amount, status, updated_at }) as Refund;

const typesOf = (transaction: ListedTransaction, ours: Payment[], refunds: Refund[] = [], credited = 10) =>
  findIssues(transaction, ours[0], refunds, credited).map(({ type }) => type);

describe('findIssues', () => {
  it('finds nothing when both sides agree', () => {
    expect(typesOf(listed(), [payment()])).toEqual([]);
    expect(
      typesOf(listed({ status: 'REFUNDED', refundedAmount: 4 }), [payment({ status: 'REFUNDED' })], [
        refund(3), refund(1), refund(5, 'FAILED'),
      ]),
    ).toEqual([]);
  });

  it('reports money that PayWay received and we know nothing about', () => {
    expect(typesOf(listed(), [])).toEqual(['UNKNOWN_PAYMENT']);
  });

  it('reports a different amount or currency', () => {
    expect(typesOf(listed({ originalAmount: 9.99 }), [payment()])).toEqual(['AMOUNT_MISMATCH']);
    expect(typesOf(listed({ originalCurrency: 'KHR' }), [payment()])).toEqual(['AMOUNT_MISMATCH']);
  });

  it('reports a top-up refunded outside the API, or a refund PayWay does not have', () => {
    expect(typesOf(listed({ status: 'REFUNDED', refundedAmount: 4 }), [payment()])).toEqual([
      'REFUND_MISMATCH',
    ]);
    expect(typesOf(listed(), [payment({ status: 'REFUNDED' })], [refund(4)])).toEqual([
      'REFUND_MISMATCH',
    ]);
  });

  it('accepts an order refunded in the portal, as no wallet is involved', () => {
    const transaction = listed({ status: 'REFUNDED', refundedAmount: 4 });
    expect(typesOf(transaction, [payment({ wallet_uid: null })])).toEqual([]);
  });

  it('accepts a refund in progress whether or not PayWay shows it yet', () => {
    const inProgress = [refund(3), refund(4, 'PROCESSING')];
    for (const [refundedAmount, expected] of [[3, []], [7, []], [5, ['REFUND_MISMATCH']]] as const) {
      const transaction = listed({ status: 'REFUNDED', refundedAmount });
      expect(typesOf(transaction, [payment()], inProgress)).toEqual(expected);
    }
  });

  it('waits a day when a refund just changed, as PayWay answered before it', () => {
    expect(typesOf(listed(), [payment()], [refund(4, 'SUCCEEDED', new Date())])).toEqual([]);
  });

  it('reports a payment that is paid at PayWay but still not here', () => {
    expect(typesOf(listed(), [payment({ status: 'PENDING' })])).toEqual(['NOT_APPROVED']);
  });
});
