/** Bakong could not be reached, refused the token, or answered something unexpected. */
export class BakongUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'BakongUnavailableError';
  }
}
