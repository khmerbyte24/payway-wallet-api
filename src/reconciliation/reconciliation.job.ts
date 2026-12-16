import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { RepeatingTask } from '../common/repeating-task.js';
import { Env } from '../config/env.js';
import { cambodianHour } from './days.js';
import { ReconciliationService } from './reconciliation.service.js';

const SECONDS_BETWEEN_LOOKS = 600;

/** Makes the daily report once RECONCILE_HOUR has passed. Safe on several servers. */
@Injectable()
export class ReconciliationJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReconciliationJob.name);
  private readonly task = new RepeatingTask(
    () => this.runIfDue(),
    (error) => this.logger.error('Reconciliation could not start', String(error)),
  );

  constructor(
    private readonly env: Env,
    private readonly reconciliation: ReconciliationService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.RECONCILE_HOUR >= 0) this.task.start(SECONDS_BETWEEN_LOOKS);
  }

  onModuleDestroy(): Promise<void> {
    return this.task.stop();
  }

  private async runIfDue(): Promise<void> {
    if (cambodianHour(new Date()) >= this.env.RECONCILE_HOUR) await this.reconciliation.runDaily();
  }
}
