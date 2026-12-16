import { constants, createHmac, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

type Body = Record<string, string | number>;

export const MERCHANT_ID = 'testmerchant';
export const PAYWAY_KEY = 'test-payway-key';

// Hash order copied from the PayWay docs, kept separate from the app's own code.
const QR_HASH_FIELDS = [
  'req_time', 'merchant_id', 'tran_id', 'amount', 'items', 'first_name', 'last_name', 'email',
  'phone', 'purchase_type', 'payment_option', 'callback_url', 'return_deeplink', 'currency',
  'custom_fields', 'return_params', 'payout', 'lifetime', 'qr_image_template',
  'credit_narration', 'debit_narration',
];
const TRANSACTION_HASH_FIELDS = ['req_time', 'merchant_id', 'tran_id'];
const LIST_HASH_FIELDS = [
  'req_time', 'merchant_id', 'from_date', 'to_date', 'from_amount', 'to_amount', 'status', 'page',
  'pagination',
];
const REFUND_HASH_FIELDS = ['request_time', 'merchant_id', 'merchant_auth'];

const RSA_KEY_BYTES = 128;
const rsaKeys = generateKeyPairSync('rsa', {
  modulusLength: RSA_KEY_BYTES * 8,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
export const PAYWAY_RSA_KEY = rsaKeys.publicKey;

/** What merchant_auth holds once PayWay decrypts it. */
export function decryptMerchantAuth(merchantAuth: string): Record<string, unknown> {
  const encrypted = Buffer.from(merchantAuth, 'base64');
  const chunks: Buffer[] = [];
  for (let i = 0; i < encrypted.length; i += RSA_KEY_BYTES) {
    chunks.push(
      privateDecrypt(
        { key: rsaKeys.privateKey, padding: constants.RSA_PKCS1_PADDING },
        encrypted.subarray(i, i + RSA_KEY_BYTES),
      ),
    );
  }
  return JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
}

interface Transaction {
  amount: number;
  currency: string;
  status: string;
  refunded: number;
  /** Defaults to now. */
  createdAt?: Date;
}

/** A local stand-in for PayWay that checks signatures and remembers transactions. */
export class FakePayway {
  readonly transactions = new Map<string, Transaction>();
  /** tran_id of every status check received, in order. */
  checked: string[] = [];
  failNextWith: { code: string; message: string } | null = null;
  /** Amount of every refund request received, in order. */
  refundRequests: number[] = [];
  listRequests = 0;
  failRefundWith: { code: string; message: string } | null = null;
  /** Hang up on the next refund request, before or after carrying it out. */
  dropRefund: 'before' | 'after' | null = null;
  private server!: Server;

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      req.on('end', () => {
        const answer = this.answer(req.url ?? '', JSON.parse(raw) as Body);
        if (answer === null) return void req.socket.destroy();
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  setStatus(tranId: string, status: string): void {
    this.transactions.set(tranId, { ...this.transactions.get(tranId)!, status });
  }

  /** A refund made in the PayWay portal, without this app. */
  refundOutside(tranId: string, amount: number): void {
    const transaction = this.transactions.get(tranId)!;
    this.transactions.set(tranId, {
      ...transaction,
      status: 'REFUNDED',
      refunded: Math.round((transaction.refunded + amount) * 100) / 100,
    });
  }

  private answer(url: string, body: Body): unknown {
    const endpoint = url.split('/').at(-1);
    const fields =
      { 'generate-qr': QR_HASH_FIELDS, refund: REFUND_HASH_FIELDS, 'transaction-list-2': LIST_HASH_FIELDS }[endpoint ?? ''] ??
      TRANSACTION_HASH_FIELDS;
    const expected = createHmac('sha512', PAYWAY_KEY)
      .update(fields.map((field) => String(body[field] ?? '')).join(''))
      .digest('base64');
    if (body.hash !== expected) return { status: { code: '1', message: 'Wrong Hash.' } };
    if (this.failNextWith) {
      const status = this.failNextWith;
      this.failNextWith = null;
      return { status };
    }

    if (endpoint === 'refund') return this.refund(String(body.merchant_auth));

    if (endpoint === 'transaction-list-2') return this.list(body);

    const tranId = String(body.tran_id);
    if (endpoint === 'generate-qr') {
      this.transactions.set(tranId, {
        amount: Number(body.amount),
        currency: String(body.currency),
        status: 'PENDING',
        refunded: 0,
      });
      return {
        qrString: `QR-${tranId}`,
        qrImage: 'data:image/png;base64,AAAA',
        abapay_deeplink: 'abamobilebank://pay',
        app_store: 'https://app.test',
        play_store: 'https://play.test',
        status: { code: '0', message: 'Success.' },
      };
    }

    if (endpoint === 'check-transaction-2') this.checked.push(tranId);
    const transaction = this.transactions.get(tranId);
    if (!transaction) return { status: { code: '6', message: 'Transaction not found' } };
    if (endpoint === 'close-transaction') {
      if (transaction.status !== 'PENDING') {
        return { status: { code: '5', message: 'Transaction not found' } };
      }
      this.setStatus(tranId, 'CANCELLED');
      return { status: { code: '00', message: 'Success!' } };
    }
    return { data: describe(transaction), status: { code: '00', message: 'Success!' } };
  }

  private list(body: Body): unknown {
    const from = String(body.from_date);
    const to = String(body.to_date);
    if (Date.parse(to) - Date.parse(from) > 3 * 86_400_000) {
      return { status: { code: '52', message: 'Maximum date rang is allowed only 3 days.' } };
    }
    this.listRequests += 1;
    const size = Number(body.pagination);
    const start = (Number(body.page) - 1) * size;
    const statuses = String(body.status).split(',');
    const data = [...this.transactions]
      .map(([tranId, transaction]) => ({
        transaction_id: tranId,
        transaction_date: cambodianTime(transaction.createdAt ?? new Date()),
        ...describe(transaction),
      }))
      .filter((row) => statuses.includes(row.payment_status))
      .filter((row) => row.transaction_date >= from && row.transaction_date <= to)
      .slice(start, start + size);
    return { data, page: String(body.page), status: { code: '00', message: 'Success!' } };
  }

  private refund(merchantAuth: string): unknown {
    const { mc_id, tran_id, refund_amount } = decryptMerchantAuth(merchantAuth);
    const amount = Number(refund_amount);
    this.refundRequests.push(amount);
    if (this.failRefundWith) {
      const status = this.failRefundWith;
      this.failRefundWith = null;
      return { status };
    }
    const drop = this.dropRefund;
    this.dropRefund = null;
    if (drop === 'before') return null;

    const transaction = this.transactions.get(String(tran_id));
    if (mc_id !== MERCHANT_ID || !transaction) {
      return { status: { code: 'PTL62', message: 'Merchant information is invalid' } };
    }
    if (transaction.refunded + amount > transaction.amount + 0.001) {
      return { status: { code: 'PTL37', message: 'Refund amount is too high' } };
    }
    this.refundOutside(String(tran_id), amount);
    if (drop === 'after') return null;
    return {
      grand_total: transaction.amount,
      total_refunded: this.transactions.get(String(tran_id))!.refunded,
      currency: transaction.currency,
      transaction_status: 'REFUNDED',
      status: { code: '00', message: 'Success!' },
    };
  }
}

function describe(transaction: Transaction) {
  const isPaid = ['APPROVED', 'REFUNDED'].includes(transaction.status);
  return {
    payment_status: transaction.status,
    original_amount: transaction.amount,
    original_currency: transaction.currency,
    payment_amount: isPaid ? transaction.amount : 0,
    payment_currency: isPaid ? transaction.currency : '',
    refund_amount: transaction.refunded,
    apv: isPaid ? '753786' : '',
  };
}

function cambodianTime(date: Date): string {
  return new Date(date.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
}
