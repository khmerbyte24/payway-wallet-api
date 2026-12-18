import { createHash, randomBytes } from 'node:crypto';
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthRepository } from './auth.repository.js';
import { EmailCodesService } from './email-codes.service.js';
import { verifyPassword } from './password.js';
import type { User } from './user.model.js';

const SESSION_DAYS = 7;
const MS_PER_DAY = 86_400_000;
const TOKEN_BYTES = 32;
const MAX_LOGIN_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MINUTES = 15;

export interface SignedIn {
  token: string;
  expiresAt: Date;
  user: User;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly repository: AuthRepository,
    private readonly codes: EmailCodesService,
  ) {}

  async login(email: string, password: string): Promise<SignedIn> {
    const user = await this.checkPassword(email, password);
    if (!user.email_verified_at) {
      await this.codes.send(user, 'VERIFY_EMAIL');
      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Enter the code we sent to your email',
      });
    }
    return this.startSession(user);
  }

  /** Counts against the login limit. Does not care whether the email is verified. */
  async checkPassword(email: string, password: string): Promise<User> {
    const attempts = await this.repository.countLoginAttempt(email, ATTEMPT_WINDOW_MINUTES);
    if (attempts > MAX_LOGIN_ATTEMPTS) {
      // No email in the log: it would tell which addresses are being tried.
      this.logger.warn(`Login refused after ${attempts} attempts in ${ATTEMPT_WINDOW_MINUTES} minutes`);
      throw new HttpException(
        `Too many attempts. Try again in ${ATTEMPT_WINDOW_MINUTES} minutes`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const user = await this.repository.findUserByEmail(email);
    const isValid = await verifyPassword(password, user?.password_hash ?? null);
    if (!user || !isValid) throw new UnauthorizedException('Wrong email or password');
    await this.repository.clearLoginAttempts(email);
    return user;
  }

  async logout(token: string): Promise<void> {
    await this.repository.deleteSession(hashToken(token));
  }

  findUserByToken(token: string): Promise<User | null> {
    return this.repository.findSessionUser(hashToken(token));
  }

  async startSession(user: User): Promise<SignedIn> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * MS_PER_DAY);
    await this.repository.createSession(user.uid, hashToken(token), expiresAt);
    return { token, expiresAt, user };
  }
}

/** A plain hash is enough here: unlike a password, the token is 256 random bits. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
