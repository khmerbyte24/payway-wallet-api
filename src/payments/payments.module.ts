import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PaywayModule } from '../payway/payway.module.js';
import { WalletsModule } from '../wallets/wallets.module.js';
import { Payment } from './payment.entity.js';
import { MyPaymentsController } from './my-payments.controller.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsRepository } from './payments.repository.js';
import { PaymentsService } from './payments.service.js';
import { PendingPaymentsJob } from './pending-payments.job.js';
import { Refund } from './refund.entity.js';
import { RefundsController } from './refunds.controller.js';
import { RefundsRepository } from './refunds.repository.js';
import { RefundsService } from './refunds.service.js';
import { TopUpsController } from './top-ups.controller.js';
import { PaywayCallbackController } from './payway-callback.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Payment, Refund]), PaywayModule, WalletsModule],
  controllers: [
    PaymentsController,
    RefundsController,
    TopUpsController,
    MyPaymentsController,
    PaywayCallbackController,
  ],
  providers: [
    PaymentsService,
    PaymentsRepository,
    RefundsService,
    RefundsRepository,
    PendingPaymentsJob,
  ],
  exports: [PaymentsRepository],
})
export class PaymentsModule {}
