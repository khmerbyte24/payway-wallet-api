import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import khqr from 'bakong-khqr';
import QRCode from 'qrcode';
import { Env } from '../config/env.js';
import { BakongUnavailableError } from './bakong.errors.js';
import { readTokenExpiry } from './bakong.token.js';
import type { BakongPayment, BakongQr, BakongQrRequest } from './bakong.types.js';

const { BakongKHQR, IndividualInfo, khqrData } = khqr;

const CHECK_BY_MD5_PATH = '/v1/check_transaction_by_md5';
const CURRENCY_CODES = { USD: khqrData.currency.usd, KHR: khqrData.currency.khr };
/** Bakong's errorCode values, as its Open API documents them. */
const NOT_FOUND = 1;
const FAILED = 3;
const UNAUTHORIZED = 6;
const MS_PER_DAY = 86_400_000;
const WARN_DAYS_BEFORE_EXPIRY = 14;

type Json = Record<string, unknown>;

/**
 * KHQR codes paid straight into our Bakong account, without PayWay. The QR is
 * made here with the NBC's SDK; Bakong's Open API only tells whether it was paid.
 * There is no API to cancel a QR or refund a payment.
 */
@Injectable()
export class BakongClient implements OnModuleInit {
  private readonly logger = new Logger(BakongClient.name);
  private readonly sdk = new BakongKHQR();

  constructor(private readonly env: Env) {}

  get isEnabled(): boolean {
    return this.env.BAKONG_ACCOUNT_ID !== '';
  }

  /** Warns ahead of time: an expired token means no payment is confirmed any more. */
  onModuleInit(): void {
    if (!this.isEnabled) return;
    const expiresAt = readTokenExpiry(this.env.BAKONG_TOKEN);
    if (!expiresAt) return;
    const daysLeft = Math.floor((expiresAt.getTime() - Date.now()) / MS_PER_DAY);
    if (daysLeft < 0) {
      this.logger.error(`BAKONG_TOKEN expired on ${expiresAt.toISOString()}; renew it now`);
    } else if (daysLeft < WARN_DAYS_BEFORE_EXPIRY) {
      this.logger.warn(`BAKONG_TOKEN expires in ${daysLeft} days (${expiresAt.toISOString()})`);
    }
  }

  async generateQr({ tranId, amount, currency, expiresAt }: BakongQrRequest): Promise<BakongQr> {
    const info = new IndividualInfo(
      this.env.BAKONG_ACCOUNT_ID,
      this.env.BAKONG_MERCHANT_NAME,
      this.env.BAKONG_MERCHANT_CITY,
      {
        currency: CURRENCY_CODES[currency],
        amount,
        billNumber: tranId,
        expirationTimestamp: expiresAt.getTime(),
      },
    );
    const { status, data } = this.sdk.generateIndividual(info);
    if (status.code !== 0 || !data) {
      // The amount was checked before, so this is a bug or a bad setting, not the payer's fault.
      throw new Error(`KHQR could not be made: ${status.message ?? 'unknown error'}`);
    }
    const qrImage = await QRCode.toDataURL(data.qr, { errorCorrectionLevel: 'M', margin: 2 });
    return { qrString: data.qr, md5: data.md5, qrImage };
  }

  /** Asks Bakong whether the QR with this MD5 was paid, and how. */
  async checkPayment(md5: string): Promise<BakongPayment> {
    const { httpStatus, body } = await this.post(CHECK_BY_MD5_PATH, { md5 });
    if (body.responseCode === 0) return parsePaid(asObject(body.data));

    const errorCode = typeof body.errorCode === 'number' ? body.errorCode : null;
    if (errorCode === NOT_FOUND) return { status: 'NOT_FOUND' };
    if (errorCode === FAILED) return { status: 'FAILED' };
    if (errorCode === UNAUTHORIZED || httpStatus === 401 || httpStatus === 403) {
      throw new BakongUnavailableError(
        `Bakong refused BAKONG_TOKEN (HTTP ${httpStatus}); renew it at api-bakong.nbc.gov.kh`,
      );
    }
    throw new BakongUnavailableError(
      `Bakong ${CHECK_BY_MD5_PATH} answered HTTP ${httpStatus}, errorCode ${String(errorCode)}: ` +
        String(body.responseMessage ?? 'no message'),
    );
  }

  private async post(path: string, payload: Json): Promise<{ httpStatus: number; body: Json }> {
    const url = new URL(path, this.env.BAKONG_BASE_URL).toString();
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.env.BAKONG_TOKEN}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.env.BAKONG_TIMEOUT_MS),
      });
      const text = await response.text();
      return { httpStatus: response.status, body: text === '' ? {} : asObject(JSON.parse(text)) };
    } catch (error) {
      throw new BakongUnavailableError(`Bakong ${path} request failed`, { cause: error });
    }
  }
}

/** Every field is needed to trust the payment, so a missing one fails closed. */
function parsePaid(data: Json): BakongPayment {
  const hash = readString(data.hash);
  const currency = readString(data.currency);
  const toAccountId = readString(data.toAccountId);
  const amount = typeof data.amount === 'number' ? data.amount : Number(data.amount);
  if (!hash || !currency || !toAccountId || !Number.isFinite(amount)) {
    throw new BakongUnavailableError('Bakong reported a payment without its hash, amount or account');
  }
  return { status: 'PAID', hash, amount, currency, toAccountId };
}

function asObject(value: unknown): Json {
  return typeof value === 'object' && value !== null ? (value as Json) : {};
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}
