import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { BackgroundTasksModule } from './common/background-tasks.js';
import { EnvModule } from './config/env.module.js';
import { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { ReconciliationModule } from './reconciliation/reconciliation.module.js';

const ONE_MINUTE_MS = 60_000;

@Module({
  imports: [
    EnvModule,
    ThrottlerModule.forRootAsync({
      inject: [Env],
      useFactory: (env: Env) => [{ ttl: ONE_MINUTE_MS, limit: env.THROTTLE_LIMIT }],
    }),
    DatabaseModule,
    BackgroundTasksModule,
    AuthModule,
    PaymentsModule,
    ReconciliationModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class PaywayApiModule {}
