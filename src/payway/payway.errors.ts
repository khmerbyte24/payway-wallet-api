/** PayWay answered, and refused the request. */
export class PaywayRejectedError extends Error {
  constructor(
    readonly paywayCode: string,
    readonly paywayMessage: string,
    readonly traceId?: string,
  ) {
    super(`PayWay rejected the request: [${paywayCode}] ${paywayMessage}`);
    this.name = 'PaywayRejectedError';
  }
}

/** PayWay could not be reached, or its answer could not be understood. */
export class PaywayUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PaywayUnavailableError';
  }
}
