import { createTransport } from 'nodemailer';
import { describe, expect, it, vi } from 'vitest';
import { BackgroundTasks } from '../common/background-tasks.js';
import type { Env } from '../config/env.js';
import { MailService } from './mail.service.js';

const sendMail = vi.fn();
vi.mock('nodemailer', () => ({ createTransport: vi.fn(() => ({ sendMail, close: vi.fn() })) }));

const createService = () =>
  new MailService(
    { SMTP_URL: 'smtp://mail.test:587', MAIL_FROM: 'Shop <no-reply@shop.test>' } as Env,
    new BackgroundTasks(),
  );
const mail = { to: 'dara@shop.test', subject: 'Hello', text: 'Body' };

describe('MailService.send', () => {
  it('sends from the configured address through the configured server', () => {
    sendMail.mockResolvedValueOnce(undefined);
    createService().send(mail);
    expect(createTransport).toHaveBeenCalledWith('smtp://mail.test:587');
    expect(sendMail).toHaveBeenCalledWith({ from: 'Shop <no-reply@shop.test>', ...mail });
  });

  it('does not fail the request when the mail server is down', async () => {
    const service = createService();
    sendMail.mockRejectedValueOnce(new Error('connection refused'));
    expect(() => service.send(mail)).not.toThrow();
    await service.onModuleDestroy();
  });
});
