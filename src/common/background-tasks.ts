import { Global, Injectable, Logger, Module, type OnModuleDestroy } from '@nestjs/common';

/**
 * Work that a response must not wait for, usually because the time it takes
 * would reveal something. Failures are logged, and shutdown waits for the rest.
 */
@Injectable()
export class BackgroundTasks implements OnModuleDestroy {
  private readonly logger = new Logger(BackgroundTasks.name);
  private readonly running = new Set<Promise<void>>();

  run(name: string, work: () => Promise<unknown>): void {
    const task: Promise<void> = work()
      .then(() => undefined)
      .catch((error: unknown) => {
        this.logger.error(`${name} failed`, error instanceof Error ? error.stack : String(error));
      })
      .finally(() => this.running.delete(task));
    this.running.add(task);
  }

  /** Also waits for tasks that the running ones start. */
  async whenIdle(): Promise<void> {
    while (this.running.size > 0) await Promise.all(this.running);
  }

  onModuleDestroy(): Promise<void> {
    return this.whenIdle();
  }
}

@Global()
@Module({ providers: [BackgroundTasks], exports: [BackgroundTasks] })
export class BackgroundTasksModule {}
