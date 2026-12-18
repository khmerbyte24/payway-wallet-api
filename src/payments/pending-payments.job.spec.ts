import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import type { PaymentsRepository } from './payments.repository.js';
import type { PaymentsService } from './payments.service.js';
import type { RefundsService } from './refunds.service.js';
import { PendingPaymentsJob } from './pending-payments.job.js';

const claimDue = vi.fn<() => Promise<string[]>>();
const settleDue = vi.fn<() => Promise<void>>();
const jobEvery = (seconds: number) =>
  new PendingPaymentsJob(
    { PENDING_CHECK_SECONDS: seconds } as Env,
    { claimDue } as unknown as PaymentsRepository,
    {} as PaymentsService,
    { settleDue } as unknown as RefundsService,
  );

beforeEach(() => {
  vi.useFakeTimers();
  claimDue.mockReset().mockResolvedValue([]);
  settleDue.mockReset().mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

describe('PendingPaymentsJob.onApplicationBootstrap', () => {
  it('runs at startup, keeps running after a failed round, and stops on shutdown', async () => {
    claimDue.mockRejectedValueOnce(new Error('database is down'));
    const job = jobEvery(30);

    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(claimDue).toHaveBeenCalledTimes(1);
    // Refunds are looked up even when checking payments failed.
    expect(settleDue).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(claimDue).toHaveBeenCalledTimes(2);

    await job.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(claimDue).toHaveBeenCalledTimes(2);
  });

  it('never overlaps a slow round, and shutdown waits for it', async () => {
    let finish!: (tranIds: string[]) => void;
    claimDue.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const job = jobEvery(30);
    job.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(claimDue).toHaveBeenCalledTimes(1);

    let isStopped = false;
    const stopping = job.onModuleDestroy().then(() => (isStopped = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(isStopped).toBe(false);
    finish([]);
    await stopping;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(claimDue).toHaveBeenCalledTimes(1);
  });

  it('does nothing when set to 0', async () => {
    jobEvery(0).onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(claimDue).not.toHaveBeenCalled();
  });
});
