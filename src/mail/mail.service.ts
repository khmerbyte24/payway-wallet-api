import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { BackgroundTasks } from '../common/background-tasks.js';
import { Env } from '../config/env.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transport: Transporter;

  constructor(
    private readonly env: Env,
    private readonly tasks: BackgroundTasks,
  ) {
    this.transport = createTransport(env.SMTP_URL);
  }

  send(mail: Mail): void {
    this.tasks.run(`Sending "${mail.subject}"`, () =>
      this.transport.sendMail({ from: this.env.MAIL_FROM, ...mail }),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.tasks.whenIdle();
    this.transport.close();
  }
}
