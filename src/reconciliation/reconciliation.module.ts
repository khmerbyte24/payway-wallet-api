import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PaywayModule } from '../payway/payway.module.js';
import { ReconciliationController } from './reconciliation.controller.js';
import { ReconciliationJob } from './reconciliation.job.js';
import { ReconciliationRepository } from './reconciliation.repository.js';
import { ReconciliationService } from './reconciliation.service.js';

@Module({
  imports: [MailModule, PaymentsModule, PaywayModule],
  controllers: [ReconciliationController],
  providers: [ReconciliationService, ReconciliationRepository, ReconciliationJob],
})
export class ReconciliationModule {}
