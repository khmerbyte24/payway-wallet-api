import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { ReconciliationJob } from './reconciliation.job.js';
import type { ReconciliationService } from './reconciliation.service.js';

const runDaily = vi.fn<() => Promise<void>>();
const jobAt = (hour: number) =>
  new ReconciliationJob(
    { RECONCILE_HOUR: hour } as Env,
    { runDaily } as unknown as ReconciliationService,
  );

beforeEach(() => {
  // 01:30 in Cambodia
  vi.useFakeTimers({ now: new Date('2026-12-15T18:30:00Z') });
  runDaily.mockReset().mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

it('waits for the hour, in Cambodian time, and survives a failure', async () => {
  runDaily.mockRejectedValueOnce(new Error('database is down'));
  const job = jobAt(2);
  job.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(29 * 60_000);
  expect(runDaily).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(12 * 60_000);
  expect(runDaily).toHaveBeenCalledTimes(2);
  await job.onModuleDestroy();
});

it('is off at -1', async () => {
  jobAt(-1).onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(86_400_000);
  expect(runDaily).not.toHaveBeenCalled();
});
