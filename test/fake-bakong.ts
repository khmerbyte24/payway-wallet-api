import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const BAKONG_ACCOUNT = 'shop@test';
export const BAKONG_TOKEN = 'test-bakong-token';

interface BakongTransaction {
  hash: string;
  amount: number;
  currency: string;
  toAccountId: string;
}

/**
 * A local stand-in for the Bakong Open API's check_transaction_by_md5, with the
 * envelope its documentation describes: responseCode 0 with data, or an errorCode.
 */
export class FakeBakong {
  /** Paid QR codes, by MD5. */
  readonly paid = new Map<string, BakongTransaction>();
  /** MD5 of QR codes whose payment failed. */
  readonly failed = new Set<string>();
  /** MD5 of every check received, in order. */
  checked: string[] = [];
  /** Answer the next checks as Bakong does once the token has expired. */
  isTokenRejected = false;
  private server!: Server;

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
      req.on('end', () => {
        const [status, body] = this.answer(req.url ?? '', req.headers.authorization, raw);
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** The payer scans the QR and pays it, by default in full into our account. */
  pay(md5: string, paid: Partial<BakongTransaction> & Pick<BakongTransaction, 'amount' | 'currency'>): void {
    this.paid.set(md5, { hash: `hash-${md5.slice(0, 8)}`, toAccountId: BAKONG_ACCOUNT, ...paid });
  }

  reset(): void {
    this.paid.clear();
    this.failed.clear();
    this.checked = [];
    this.isTokenRejected = false;
  }

  private answer(url: string, authorization: string | undefined, raw: string): [number, object] {
    if (this.isTokenRejected || authorization !== `Bearer ${BAKONG_TOKEN}`) {
      return [401, { responseCode: 1, responseMessage: 'Unauthorized', errorCode: 6, data: null }];
    }
    if (url !== '/v1/check_transaction_by_md5') return [404, {}];
    const { md5 } = JSON.parse(raw) as { md5: string };
    this.checked.push(md5);

    const transaction = this.paid.get(md5);
    if (transaction) {
      const data = { ...transaction, fromAccountId: 'payer@abaa', description: '', createdDateMs: Date.now(), acknowledgedDateMs: Date.now() };
      return [200, { responseCode: 0, responseMessage: 'Getting transaction successfully.', errorCode: null, data }];
    }
    if (this.failed.has(md5)) {
      return [200, { responseCode: 1, responseMessage: 'Transaction failed.', errorCode: 3, data: null }];
    }
    return [200, { responseCode: 1, responseMessage: 'Transaction could not be found. Please check and try again.', errorCode: 1, data: null }];
  }
}
