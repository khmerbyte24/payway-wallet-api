import { createHmac, randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { Env } from '../config/env.js';
import { MailService } from '../mail/mail.service.js';
import { resetPasswordMail, verifyEmailMail } from './auth-mails.js';
import { EmailCodesRepository, type CodePurpose } from './email-codes.repository.js';
import { User } from './user.entity.js';

export const CODE_LIFETIME_MINUTES = 15;

// No 0/O or 1/I. 32^8 is about a trillion codes, too many to guess in 15 minutes.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

const MAILS = { VERIFY_EMAIL: verifyEmailMail, RESET_PASSWORD: resetPasswordMail };

@Injectable()
export class EmailCodesService {
  constructor(
    private readonly env: Env,
    private readonly dataSource: DataSource,
    private readonly codes: EmailCodesRepository,
    private readonly mail: MailService,
  ) {}

  /**
   * Emails a new code, unless one was sent too recently. newPasswordHash is
   * stored together with the code or not at all.
   * A VERIFY_EMAIL code does nothing once the email is verified. That is checked
   * here with the user locked, because the given user may be out of date, and
   * otherwise a late request could replace the password of a verified account.
   */
  async send(user: User, purpose: CodePurpose, newPasswordHash?: string): Promise<void> {
    const code = generateCode();
    const isReplaced = await this.dataSource.transaction(async (manager) => {
      if (purpose === 'VERIFY_EMAIL') {
        const unverified = await manager.findOne(User, {
          where: { id: user.id, emailVerifiedAt: IsNull() },
          lock: { mode: 'pessimistic_write' },
        });
        if (!unverified) return false;
      }
      const codeHash = this.hash(user.id, purpose, code);
      const isAllowed = await this.codes.replace(
        manager,
        user.id,
        purpose,
        codeHash,
        CODE_LIFETIME_MINUTES,
      );
      if (isAllowed && newPasswordHash) {
        await manager.update(User, { id: user.id }, { passwordHash: newPasswordHash });
      }
      return isAllowed;
    });
    if (isReplaced) {
      const readable = `${code.slice(0, 4)}-${code.slice(4)}`;
      this.mail.send({ to: user.email, ...MAILS[purpose](readable, CODE_LIFETIME_MINUTES) });
    }
  }

  consume(userId: string, purpose: CodePurpose, code: string): Promise<boolean> {
    return this.codes.consume(userId, purpose, this.hash(userId, purpose, code));
  }

  /** Keyed, so that a copy of the database alone is not enough to recover codes. */
  private hash(userId: string, purpose: CodePurpose, code: string): string {
    const normalized = code.toUpperCase().replace(/[\s-]/g, '');
    return createHmac('sha256', this.env.API_KEY)
      .update(`email-code:${purpose}:${userId}:${normalized}`)
      .digest('hex');
  }
}

function generateCode(): string {
  return Array.from(
    { length: CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
}
