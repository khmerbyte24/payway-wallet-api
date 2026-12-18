import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { BackgroundTasks } from '../common/background-tasks.js';
import { AuthRepository } from './auth.repository.js';
import { AuthService, type SignedIn } from './auth.service.js';
import { EmailCodesService } from './email-codes.service.js';
import { hashPassword } from './password.js';

/** Registration and password recovery, both proven by a code sent to the email. */
@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly repository: AuthRepository,
    private readonly auth: AuthService,
    private readonly codes: EmailCodesService,
    private readonly tasks: BackgroundTasks,
  ) {}

  /**
   * Never says whether the email has an account: its owner learns that by email.
   * Until the email is verified, registering again replaces the password, so
   * nobody can keep an email they do not own. The lookup runs in the background
   * so that the response time does not tell either.
   */
  async register(email: string, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);
    this.tasks.run('Registering', () => this.createOrNotify(email, passwordHash));
  }

  private async createOrNotify(email: string, passwordHash: string): Promise<void> {
    const existing = await this.repository.findUserByEmail(email);
    if (existing?.email_verified_at) return this.codes.send(existing, 'RESET_PASSWORD');

    const user = existing ?? (await this.repository.createUser(email, passwordHash));
    if (user) await this.codes.send(user, 'VERIFY_EMAIL', passwordHash);
  }

  /**
   * The password is needed as well as the code. Otherwise someone could
   * register another person's email with their own password, and that person
   * would open the account for them by entering the code.
   */
  async verifyEmail(email: string, password: string, code: string): Promise<SignedIn> {
    const user = await this.auth.checkPassword(email, password);
    const isVerified =
      (await this.codes.consume(user.uid, 'VERIFY_EMAIL', code)) &&
      (await this.repository.markVerified(user.uid, user.password_hash));
    if (!isVerified) throw wrongCode();
    this.logger.log(`User ${user.uid} verified their email`);
    return this.auth.startSession(user);
  }

  /** Runs in the background for the same reason as register. */
  forgotPassword(email: string): void {
    this.tasks.run('Sending a reset code', async () => {
      const user = await this.repository.findUserByEmail(email);
      if (user) await this.codes.send(user, 'RESET_PASSWORD');
    });
  }

  async resetPassword(email: string, code: string, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);
    const user = await this.repository.findUserByEmail(email);
    if (!user || !(await this.codes.consume(user.uid, 'RESET_PASSWORD', code))) throw wrongCode();
    await this.repository.replacePassword(user, passwordHash);
    this.logger.log(`User ${user.uid} set a new password; all sessions ended`);
  }
}

function wrongCode(): BadRequestException {
  return new BadRequestException('Wrong or expired code');
}
