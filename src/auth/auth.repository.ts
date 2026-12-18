import { Injectable } from '@nestjs/common';
import { isUniqueViolation } from '../database/postgres-errors.js';
import { PrismaService } from '../database/prisma.service.js';
import { toUser, type User } from './user.model.js';

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Returns null when the email is taken. */
  async createUser(email: string, password_hash: string): Promise<User | null> {
    try {
      return toUser(await this.prisma.users.create({ data: { email, password_hash, role: 'USER' } }));
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  async findUserByEmail(email: string): Promise<User | null> {
    const row = await this.prisma.users.findUnique({ where: { email } });
    return row && toUser(row);
  }

  /** Fails if the password changed since it was checked. */
  async markVerified(userUid: string, password_hash: string): Promise<boolean> {
    const { count } = await this.prisma.users.updateMany({
      where: { uid: userUid, password_hash },
      data: { email_verified_at: new Date() },
    });
    return count > 0;
  }

  /**
   * Sets a password after a reset. The code proved who owns the email, so it
   * counts as verified. Every device is signed out, in case one was not theirs.
   */
  async replacePassword({ uid, email }: User, password_hash: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.users.update({
        where: { uid },
        data: { password_hash, email_verified_at: new Date() },
      }),
      this.prisma.sessions.deleteMany({ where: { user_uid: uid } }),
      this.prisma.email_codes.deleteMany({ where: { user_uid: uid } }),
      this.prisma.login_attempts.deleteMany({ where: { email } }),
    ]);
  }

  /**
   * Counts a login attempt and returns how many were made in the current
   * window. Counting first, in one statement, means that parallel guesses
   * cannot slip past the limit.
   */
  async countLoginAttempt(email: string, windowMinutes: number): Promise<number> {
    await this.prisma.$executeRaw`
      DELETE FROM login_attempts WHERE started_at < now() - ${windowMinutes}::int * interval '1 minute'`;
    const [attempts] = await this.prisma.$queryRaw<[{ count: number }]>`
      INSERT INTO login_attempts (email, count, started_at) VALUES (${email}, 1, now())
      ON CONFLICT (email) DO UPDATE SET count = login_attempts.count + 1
      RETURNING count`;
    return attempts.count;
  }

  async clearLoginAttempts(email: string): Promise<void> {
    await this.prisma.login_attempts.deleteMany({ where: { email } });
  }

  /** Also clears the user's expired sessions, so they do not pile up. */
  async createSession(user_uid: string, token_hash: string, expires_at: Date): Promise<void> {
    await this.prisma.sessions.deleteMany({ where: { user_uid, expires_at: { lt: new Date() } } });
    await this.prisma.sessions.create({ data: { user_uid, token_hash, expires_at } });
  }

  async findSessionUser(token_hash: string): Promise<User | null> {
    const session = await this.prisma.sessions.findFirst({
      where: { token_hash, expires_at: { gt: new Date() } },
      include: { user: true },
    });
    return session ? toUser(session.user) : null;
  }

  async deleteSession(token_hash: string): Promise<void> {
    await this.prisma.sessions.deleteMany({ where: { token_hash } });
  }
}
