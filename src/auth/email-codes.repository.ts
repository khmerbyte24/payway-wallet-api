import { Injectable } from '@nestjs/common';
import { PrismaService, type Db } from '../database/prisma.service.js';

export type CodePurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';

@Injectable()
export class EmailCodesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Replaces the user's code for this purpose. Returns false, and changes
   * nothing, less than a minute after the last one or after 10 in a day.
   */
  async replace(
    db: Db,
    userUid: string,
    purpose: CodePurpose,
    codeHash: string,
    lifetimeMinutes: number,
  ): Promise<boolean> {
    const changed = await db.$executeRaw`
      INSERT INTO email_codes AS c
        (user_uid, purpose, code_hash, expires_at, sent_at, day_started_at, sent_that_day)
      VALUES (${userUid}::uuid, ${purpose}, ${codeHash},
              now() + ${lifetimeMinutes}::int * interval '1 minute', now(), now(), 1)
      ON CONFLICT (user_uid, purpose) DO UPDATE SET
        code_hash = excluded.code_hash,
        expires_at = excluded.expires_at,
        sent_at = now(),
        day_started_at = CASE WHEN c.day_started_at < now() - interval '1 day'
                              THEN now() ELSE c.day_started_at END,
        sent_that_day = CASE WHEN c.day_started_at < now() - interval '1 day'
                             THEN 1 ELSE c.sent_that_day + 1 END
      WHERE c.sent_at < now() - interval '1 minute'
        AND (c.sent_that_day < 10 OR c.day_started_at < now() - interval '1 day')`;
    return changed > 0;
  }

  /** Uses up a valid code. Only one of several parallel calls gets true. */
  async consume(userUid: string, purpose: CodePurpose, codeHash: string): Promise<boolean> {
    const count = await this.prisma.$executeRaw`
      DELETE FROM email_codes
      WHERE user_uid = ${userUid}::uuid AND purpose = ${purpose} AND code_hash = ${codeHash}
        AND expires_at > now()`;
    return count > 0;
  }
}
