/**
 * Repeats work with a pause after each round, so rounds never overlap. A failed
 * round is reported and the next one still runs.
 */
export class RepeatingTask {
  private timer?: NodeJS.Timeout;
  private currentRound: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(
    private readonly work: () => Promise<void>,
    private readonly onError: (error: unknown) => void,
  ) {}

  get isStopped(): boolean {
    return this.stopped;
  }

  start(pauseSeconds: number): void {
    this.schedule(0, pauseSeconds * 1000);
  }

  /** Waits for the current round, so that the database is still there for it. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.currentRound;
  }

  private schedule(delayMs: number, pauseMs: number): void {
    this.timer = setTimeout(() => {
      this.currentRound = this.work()
        .catch(this.onError)
        .then(() => {
          if (!this.stopped) this.schedule(pauseMs, pauseMs);
        });
    }, delayMs);
  }
}
