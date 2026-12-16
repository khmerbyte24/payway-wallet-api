import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

export type CodePurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';

@Injectable()
export class EmailCodesRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Replaces the user's code for this purpose. Returns false, and changes
   * nothing, less than a minute after the last one or after 10 in a day.
   */
  async replace(
    manager: EntityManager,
    userId: string,
    purpose: CodePurpose,
    codeHash: string,
    lifetimeMinutes: number,
  ): Promise<boolean> {
    const rows = (await manager.query(
      `INSERT INTO email_codes AS c
         (user_id, purpose, code_hash, expires_at, sent_at, day_started_at, sent_that_day)
       VALUES ($1, $2, $3, now() + $4::int * interval '1 minute', now(), now(), 1)
       ON CONFLICT (user_id, purpose) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         sent_at = now(),
         day_started_at = CASE WHEN c.day_started_at < now() - interval '1 day'
                               THEN now() ELSE c.day_started_at END,
         sent_that_day = CASE WHEN c.day_started_at < now() - interval '1 day'
                              THEN 1 ELSE c.sent_that_day + 1 END
       WHERE c.sent_at < now() - interval '1 minute'
         AND (c.sent_that_day < 10 OR c.day_started_at < now() - interval '1 day')
       RETURNING 1`,
      [userId, purpose, codeHash, lifetimeMinutes],
    )) as unknown[];
    return rows.length > 0;
  }

  /** Uses up a valid code. Only one of several parallel calls gets true. */
  async consume(userId: string, purpose: CodePurpose, codeHash: string): Promise<boolean> {
    const [, count] = (await this.dataSource.query(
      `DELETE FROM email_codes
       WHERE user_id = $1 AND purpose = $2 AND code_hash = $3 AND expires_at > now()`,
      [userId, purpose, codeHash],
    )) as [unknown[], number];
    return count > 0;
  }
}
