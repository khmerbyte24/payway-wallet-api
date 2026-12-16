import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module.js';
import { AccessGuard } from './access.guard.js';
import { AccountService } from './account.service.js';
import { AuthController } from './auth.controller.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService } from './auth.service.js';
import { EmailCodesRepository } from './email-codes.repository.js';
import { EmailCodesService } from './email-codes.service.js';
import { Session } from './session.entity.js';
import { User } from './user.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([User, Session]), MailModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    AccountService,
    AuthRepository,
    EmailCodesService,
    EmailCodesRepository,
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
})
export class AuthModule {}
