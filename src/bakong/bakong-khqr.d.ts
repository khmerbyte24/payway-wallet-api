// The parts of the NBC's KHQR SDK (CommonJS, untyped) that this app uses.
declare module 'bakong-khqr' {
  interface KhqrResponse<T> {
    /** 0 on success, 1 on error. */
    status: { code: number; errorCode: number | null; message: string | null };
    data: T | null;
  }

  interface IndividualOptions {
    /** ISO 4217 number: 840 for USD, 116 for KHR. */
    currency?: number;
    amount?: number;
    billNumber?: string;
    storeLabel?: string;
    terminalLabel?: string;
    /** Milliseconds since 1970. Required whenever there is an amount. */
    expirationTimestamp?: number;
  }

  class IndividualInfo {
    constructor(
      bakongAccountID: string,
      merchantName: string,
      merchantCity: string,
      optional?: IndividualOptions,
    );
  }

  class BakongKHQR {
    generateIndividual(info: IndividualInfo): KhqrResponse<{ qr: string; md5: string }>;
    static verify(qr: string): { isValid: boolean };
  }

  const khqr: {
    BakongKHQR: typeof BakongKHQR;
    IndividualInfo: typeof IndividualInfo;
    khqrData: { currency: { usd: number; khr: number } };
  };
  export default khqr;
}
