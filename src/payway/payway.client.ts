import { Injectable } from '@nestjs/common';
import { Env } from '../config/env.js';
import { PaywayRejectedError, PaywayUnavailableError } from './payway.errors.js';
import { formatRequestTime, signPayway } from './payway.hash.js';
import { encryptForPayway } from './payway.rsa.js';
import {
  PAYWAY_STATUSES,
  type GeneratedQr,
  type GenerateQrRequest,
  type ListedTransaction,
  type PaywayStatus,
  type VerifiedTransaction,
} from './payway.types.js';

const PAYMENTS_PATH = '/api/payment-gateway/v1/payments';
const REFUND_PATH = '/api/merchant-portal/merchant-access/online-transaction/refund';
/** The most PayWay allows. */
const LIST_PAGE_SIZE = 1000;
const SUCCESS_CODES = new Set(['0', '00']);

type Json = Record<string, unknown>;

/** HTTP client for ABA PayWay. Docs: https://developer.payway.com.kh/aba-qr-api/qr-api */
@Injectable()
export class PaywayClient {
  constructor(private readonly env: Env) {}

  async generateQr(request: GenerateQrRequest): Promise<GeneratedQr> {
    const fields = {
      req_time: formatRequestTime(new Date()),
      merchant_id: this.env.PAYWAY_MERCHANT_ID,
      tran_id: request.tranId,
      amount: request.amount,
      purchase_type: 'purchase',
      payment_option: request.paymentOption,
      callback_url: Buffer.from(this.env.PAYWAY_CALLBACK_URL).toString('base64'),
      currency: request.currency,
      lifetime: request.lifetimeMinutes,
      qr_image_template: this.env.PAYWAY_QR_TEMPLATE,
    };
    // Order is fixed by PayWay. Optional fields we do not send (items, names,
    // email, phone, deeplink, ...) contribute an empty string to the hash.
    const hash = this.sign([
      fields.req_time,
      fields.merchant_id,
      fields.tran_id,
      String(fields.amount),
      fields.purchase_type,
      fields.payment_option,
      fields.callback_url,
      fields.currency,
      String(fields.lifetime),
      fields.qr_image_template,
    ]);

    const body = await this.post(`${PAYMENTS_PATH}/generate-qr`, { ...fields, hash });
    const qrString = readString(body.qrString);
    const qrImage = readString(body.qrImage);
    if (!qrString || !qrImage) {
      throw new PaywayUnavailableError('PayWay reported success without returning a QR');
    }
    return {
      qrString,
      qrImage,
      deeplink: readString(body.abapay_deeplink),
      appStoreUrl: readString(body.app_store),
      playStoreUrl: readString(body.play_store),
    };
  }

  /** PayWay only answers for transactions created within the last 7 days. */
  checkTransaction(tranId: string): Promise<VerifiedTransaction> {
    return this.readTransaction('check-transaction-2', tranId);
  }

  /** Works for payments of any age, but PayWay allows only 10 calls a minute. */
  getTransactionDetails(tranId: string): Promise<VerifiedTransaction> {
    return this.readTransaction('transaction-detail', tranId, true);
  }

  private async readTransaction(
    endpoint: string,
    tranId: string,
    needsRefundTotal = false,
  ): Promise<VerifiedTransaction> {
    const body = await this.post(`${PAYMENTS_PATH}/${endpoint}`, this.transactionRequest(tranId));
    return parseTransaction(asObject(body.data), needsRefundTotal);
  }

  /**
   * Every transaction paid in these days (YYYY-MM-DD, at most 3), by the day it
   * was created. PayWay allows 50 requests a minute.
   */
  async listPaidTransactions(from: string, to: string): Promise<ListedTransaction[]> {
    const transactions = new Map<string, ListedTransaction>();
    // Until a page brings nothing new. A short page is not proof of the end:
    // PayWay could send fewer rows than asked for.
    for (let page = 1; ; page++) {
      const rows = await this.listPage(`${from} 00:00:00`, `${to} 23:59:59`, page);
      const sizeBefore = transactions.size;
      for (const row of rows.map(parseListed)) transactions.set(row.tranId, row);
      if (transactions.size === sizeBefore) return [...transactions.values()];
    }
  }

  private async listPage(fromDate: string, toDate: string, page: number): Promise<Json[]> {
    const fields = {
      req_time: formatRequestTime(new Date()),
      merchant_id: this.env.PAYWAY_MERCHANT_ID,
      from_date: fromDate,
      to_date: toDate,
      status: 'APPROVED,REFUNDED',
      page: String(page),
      pagination: String(LIST_PAGE_SIZE),
    };
    // This is the order PayWay signs them in, without the optional amounts.
    const hash = this.sign(Object.values(fields));
    const { data } = await this.post(`${PAYMENTS_PATH}/transaction-list-2`, { ...fields, hash });
    if (!Array.isArray(data)) throw new PaywayUnavailableError('PayWay returned no transaction list');
    return data.map(asObject);
  }

  async closeTransaction(tranId: string): Promise<void> {
    await this.post(`${PAYMENTS_PATH}/close-transaction`, this.transactionRequest(tranId));
  }

  get canRefund(): boolean {
    return this.env.PAYWAY_RSA_PUBLIC_KEY !== '';
  }

  /**
   * Returns the total refunded so far, if PayWay gives it. Calling this again
   * refunds again: only retry after checking what happened to the first call.
   */
  async refund(tranId: string, amount: number): Promise<number | null> {
    const requestTime = formatRequestTime(new Date());
    const merchantId = this.env.PAYWAY_MERCHANT_ID;
    const merchantAuth = encryptForPayway(
      { mc_id: merchantId, tran_id: tranId, refund_amount: amount },
      this.env.PAYWAY_RSA_PUBLIC_KEY,
    );
    const body = await this.post(REFUND_PATH, {
      request_time: requestTime,
      merchant_id: merchantId,
      merchant_auth: merchantAuth,
      hash: this.sign([requestTime, merchantId, merchantAuth]),
    });
    return readNumber(body.total_refunded);
  }

  private transactionRequest(tranId: string): Json {
    const reqTime = formatRequestTime(new Date());
    const merchantId = this.env.PAYWAY_MERCHANT_ID;
    return {
      req_time: reqTime,
      merchant_id: merchantId,
      tran_id: tranId,
      hash: this.sign([reqTime, merchantId, tranId]),
    };
  }

  private sign(values: string[]): string {
    return signPayway(values, this.env.PAYWAY_API_KEY);
  }

  private async post(path: string, payload: Json): Promise<Json> {
    const { httpStatus, body } = await this.send(path, payload);
    const status = asObject(body.status);
    const code = status.code === undefined ? null : String(status.code);
    if (code === null) {
      throw new PaywayUnavailableError(`PayWay ${path} returned HTTP ${httpStatus} without a status`);
    }
    if (!SUCCESS_CODES.has(code)) {
      throw new PaywayRejectedError(
        code,
        readString(status.message) ?? 'Unknown error',
        readString(status.trace_id) ?? undefined,
      );
    }
    return body;
  }

  private async send(path: string, payload: Json): Promise<{ httpStatus: number; body: Json }> {
    const url = new URL(path, this.env.PAYWAY_BASE_URL).toString();
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.env.PAYWAY_TIMEOUT_MS),
      });
      return { httpStatus: response.status, body: asObject(await response.json()) };
    } catch (error) {
      throw new PaywayUnavailableError(`PayWay ${path} request failed`, { cause: error });
    }
  }
}

/**
 * needsRefundTotal: refuse the answer without a readable total, as is always
 * done for a REFUNDED transaction. Taking it as 0
 * would look like "nothing was refunded", and release money already refunded.
 */
function parseTransaction(data: Json, needsRefundTotal: boolean): VerifiedTransaction {
  const status = data.payment_status;
  const originalAmount = readNumber(data.original_amount);
  if (!isPaywayStatus(status) || originalAmount === null) {
    throw new PaywayUnavailableError(
      `PayWay returned an unexpected transaction (payment_status: ${String(status)})`,
    );
  }
  const refundedAmount = readNumber(data.refund_amount);
  if ((needsRefundTotal || status === 'REFUNDED') && refundedAmount === null) {
    throw new PaywayUnavailableError('PayWay returned a transaction without its refunded total');
  }
  return {
    status,
    originalAmount,
    paidAmount: readNumber(data.payment_amount),
    paidCurrency: readString(data.payment_currency),
    refundedAmount: refundedAmount ?? 0,
    approvalCode: readString(data.apv),
  };
}

function parseListed(data: Json): ListedTransaction {
  const tranId = readString(data.transaction_id);
  const originalCurrency = readString(data.original_currency);
  const day = /^\d{4}-\d{2}-\d{2}/.exec(String(data.transaction_date))?.[0];
  if (!tranId || !originalCurrency || !day) {
    throw new PaywayUnavailableError('PayWay returned an unexpected transaction in its list');
  }
  return { ...parseTransaction(data, true), tranId, originalCurrency, day };
}

function isPaywayStatus(value: unknown): value is PaywayStatus {
  return PAYWAY_STATUSES.some((status) => status === value);
}

function asObject(value: unknown): Json {
  return typeof value === 'object' && value !== null ? (value as Json) : {};
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function readNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
