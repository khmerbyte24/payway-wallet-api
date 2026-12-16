import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Env } from '../config/env.js';
import { Session } from '../auth/session.entity.js';
import { User } from '../auth/user.entity.js';
import { Payment } from '../payments/payment.entity.js';
import { Refund } from '../payments/refund.entity.js';
import { ReconciliationIssue, ReconciliationRun } from '../reconciliation/reconciliation.entities.js';
import { WalletEntry } from '../wallets/wallet-entry.entity.js';
import { Wallet } from '../wallets/wallet.entity.js';
import { CreatePayments1797379200000 } from './migrations/1797379200000-create-payments.js';
import { CreateWallets1797386400000 } from './migrations/1797386400000-create-wallets.js';
import { CheckPendingPayments1797393600000 } from './migrations/1797393600000-check-pending-payments.js';
import { CreateUsers1797400800000 } from './migrations/1797400800000-create-users.js';
import { LimitLoginsRecheckExpired1797404400000 } from './migrations/1797404400000-limit-logins-recheck-expired.js';
import { VerifyEmails1797408000000 } from './migrations/1797408000000-verify-emails.js';
import { CreateRefunds1797411600000 } from './migrations/1797411600000-create-refunds.js';
import { CreateReconciliation1797415200000 } from './migrations/1797415200000-create-reconciliation.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [Env],
      useFactory: (env: Env) => ({
        type: 'postgres' as const,
        url: env.DATABASE_URL,
        entities: [
          User,
          Session,
          Payment,
          Refund,
          Wallet,
          WalletEntry,
          ReconciliationRun,
          ReconciliationIssue,
        ],
        migrations: [
          CreatePayments1797379200000,
          CreateWallets1797386400000,
          CheckPendingPayments1797393600000,
          CreateUsers1797400800000,
          LimitLoginsRecheckExpired1797404400000,
          VerifyEmails1797408000000,
          CreateRefunds1797411600000,
          CreateReconciliation1797415200000,
        ],
        migrationsRun: true,
        synchronize: false,
      }),
    }),
  ],
})
export class DatabaseModule {}
