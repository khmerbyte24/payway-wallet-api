import { createHmac, randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Env } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { resetPasswordMail, verifyEmailMail } from './auth-mails.js';
import { EmailCodesRepository, type CodePurpose } from './email-codes.repository.js';
import type { User } from './user.model.js';

export const CODE_LIFETIME_MINUTES = 15;

// No 0/O or 1/I. 32^8 is about a trillion codes, too many to guess in 15 minutes.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

const MAILS = { VERIFY_EMAIL: verifyEmailMail, RESET_PASSWORD: resetPasswordMail };

@Injectable()
export class EmailCodesService {
  private readonly logger = new Logger(EmailCodesService.name);

  constructor(
    private readonly env: Env,
    private readonly prisma: PrismaService,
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
    const isReplaced = await this.prisma.$transaction(async (tx) => {
      if (purpose === 'VERIFY_EMAIL') {
        const unverified = await tx.$queryRaw<unknown[]>`
          SELECT 1 FROM users WHERE uid = ${user.uid}::uuid AND email_verified_at IS NULL FOR UPDATE`;
        if (unverified.length === 0) return false;
      }
      const codeHash = this.hash(user.uid, purpose, code);
      const isAllowed = await this.codes.replace(tx, user.uid, purpose, codeHash, CODE_LIFETIME_MINUTES);
      if (isAllowed && newPasswordHash) {
        await tx.users.update({ where: { uid: user.uid }, data: { password_hash: newPasswordHash } });
      }
      return isAllowed;
    });
    if (isReplaced) {
      const readable = `${code.slice(0, 4)}-${code.slice(4)}`;
      this.mail.send({ to: user.email, ...MAILS[purpose](readable, CODE_LIFETIME_MINUTES) });
      this.logger.log(`Sent a ${purpose} code to user ${user.uid}`);
    }
  }

  consume(userUid: string, purpose: CodePurpose, code: string): Promise<boolean> {
    return this.codes.consume(userUid, purpose, this.hash(userUid, purpose, code));
  }

  /** Keyed, so that a copy of the database alone is not enough to recover codes. */
  private hash(userUid: string, purpose: CodePurpose, code: string): string {
    const normalized = code.toUpperCase().replace(/[\s-]/g, '');
    return createHmac('sha256', this.env.API_KEY)
      .update(`email-code:${purpose}:${userUid}:${normalized}`)
      .digest('hex');
  }
}

function generateCode(): string {
  return Array.from(
    { length: CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
}
