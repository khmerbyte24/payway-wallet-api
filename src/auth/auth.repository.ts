import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThan, type Repository } from 'typeorm';
import { isUniqueViolation } from '../database/postgres-errors.js';
import { Session } from './session.entity.js';
import { User } from './user.entity.js';

@Injectable()
export class AuthRepository {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
  ) {}

  /** Returns null when the email is taken. */
  async createUser(email: string, passwordHash: string): Promise<User | null> {
    try {
      return await this.users.save(this.users.create({ email, passwordHash, role: 'USER' }));
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  }

  findUserByEmail(email: string): Promise<User | null> {
    return this.users.findOneBy({ email });
  }

  /** Fails if the password changed since it was checked. */
  async markVerified(userId: string, passwordHash: string): Promise<boolean> {
    const result = await this.users.update(
      { id: userId, passwordHash },
      { emailVerifiedAt: new Date() },
    );
    return (result.affected ?? 0) > 0;
  }

  /**
   * Sets a password after a reset. The code proved who owns the email, so it
   * counts as verified. Every device is signed out, in case one was not theirs.
   */
  async replacePassword({ id, email }: User, passwordHash: string): Promise<void> {
    await this.users.manager.transaction(async (manager) => {
      await manager.update(User, { id }, { passwordHash, emailVerifiedAt: new Date() });
      await manager.delete(Session, { userId: id });
      await manager.query('DELETE FROM email_codes WHERE user_id = $1', [id]);
      await manager.query('DELETE FROM login_attempts WHERE email = $1', [email]);
    });
  }

  /**
   * Counts a login attempt and returns how many were made in the current
   * window. Counting first, in one statement, means that parallel guesses
   * cannot slip past the limit.
   */
  async countLoginAttempt(email: string, windowMinutes: number): Promise<number> {
    await this.users.query(
      `DELETE FROM login_attempts WHERE started_at < now() - $1::int * interval '1 minute'`,
      [windowMinutes],
    );
    const [attempts] = (await this.users.query(
      `INSERT INTO login_attempts (email, count, started_at) VALUES ($1, 1, now())
       ON CONFLICT (email) DO UPDATE SET count = login_attempts.count + 1
       RETURNING count`,
      [email],
    )) as [{ count: number }];
    return attempts.count;
  }

  async clearLoginAttempts(email: string): Promise<void> {
    await this.users.query('DELETE FROM login_attempts WHERE email = $1', [email]);
  }

  /** Also clears the user's expired sessions, so they do not pile up. */
  async createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.sessions.delete({ userId, expiresAt: LessThan(new Date()) });
    await this.sessions.insert({ userId, tokenHash, expiresAt });
  }

  async findSessionUser(tokenHash: string): Promise<User | null> {
    const session = await this.sessions.findOne({
      where: { tokenHash, expiresAt: MoreThan(new Date()) },
      relations: { user: true },
    });
    return session?.user ?? null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.sessions.delete({ tokenHash });
  }
}
