import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { RepeatingTask } from '../common/repeating-task.js';
import { Env } from '../config/env.js';
import { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';
import { RefundsService } from './refunds.service.js';

const BATCH_SIZE = 50;
const PARALLEL_CHECKS = 5;

/**
 * Asks PayWay about unpaid payments, so that a lost callback never loses a
 * payment, and marks those that ran out EXPIRED. Then looks up refunds whose
 * result is unknown. Safe to run on several servers.
 */
@Injectable()
export class PendingPaymentsJob implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PendingPaymentsJob.name);
  private readonly task = new RepeatingTask(
    () => this.runOnce(),
    (error) => this.logger.error('Checking pending payments failed', stackOf(error)),
  );

  constructor(
    private readonly env: Env,
    private readonly repository: PaymentsRepository,
    private readonly payments: PaymentsService,
    private readonly refunds: RefundsService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.env.PENDING_CHECK_SECONDS > 0) this.task.start(this.env.PENDING_CHECK_SECONDS);
  }

  onModuleDestroy(): Promise<void> {
    return this.task.stop();
  }

  async runOnce(): Promise<void> {
    try {
      await this.checkPayments();
    } finally {
      if (!this.task.isStopped) await this.refunds.settleDue();
    }
  }

  private async checkPayments(): Promise<void> {
    const tranIds = await this.repository.claimDue(BATCH_SIZE);
    for (let i = 0; i < tranIds.length && !this.task.isStopped; i += PARALLEL_CHECKS) {
      await Promise.all(
        tranIds.slice(i, i + PARALLEL_CHECKS).map((tranId) => this.settle(tranId)),
      );
    }
  }

  private async settle(tranId: string): Promise<void> {
    try {
      const payment = await this.payments.refresh(tranId);
      if (payment.status === 'PENDING' && (await this.repository.markExpired(tranId))) {
        this.logger.log(`Payment ${tranId} is now EXPIRED`);
      }
    } catch (error) {
      // Left pending: a later round tries again.
      this.logger.warn(`Could not check ${tranId}: ${messageOf(error)}`);
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stackOf(error: unknown): string | undefined {
  return error instanceof Error ? error.stack : undefined;
}
