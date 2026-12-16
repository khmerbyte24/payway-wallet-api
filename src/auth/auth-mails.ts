import type { Mail } from '../mail/mail.service.js';

type MailContent = Omit<Mail, 'to'>;

export function verifyEmailMail(code: string, minutes: number): MailContent {
  return {
    subject: 'លេខកូដផ្ទៀងផ្ទាត់អ៊ីមែល / Verify your email',
    text: `លេខកូដផ្ទៀងផ្ទាត់របស់អ្នកគឺ៖ ${code}
លេខកូដនេះប្រើបានរយៈពេល ${minutes} នាទី។ សូមកុំប្រាប់លេខកូដនេះទៅអ្នកណាម្នាក់។
បើអ្នកមិនបានស្នើសុំទេ សូមកុំអើពើនឹងអ៊ីមែលនេះ។

Your verification code is: ${code}
It works for ${minutes} minutes. Do not share it with anyone.
If you did not ask for this, ignore this email.
`,
  };
}

/** Also sent when someone registers with an email that already has an account. */
export function resetPasswordMail(code: string, minutes: number): MailContent {
  return {
    subject: 'លេខកូដប្ដូរពាក្យសម្ងាត់ / Reset your password',
    text: `អ្នកមានគណនីរួចហើយ។ លេខកូដសម្រាប់ប្ដូរពាក្យសម្ងាត់គឺ៖ ${code}
លេខកូដនេះប្រើបានរយៈពេល ${minutes} នាទី។ សូមកុំប្រាប់លេខកូដនេះទៅអ្នកណាម្នាក់។
បើអ្នកមិនបានស្នើសុំទេ សូមកុំអើពើនឹងអ៊ីមែលនេះ។ ពាក្យសម្ងាត់របស់អ្នកនៅដដែល។

You already have an account. Your code to set a new password is: ${code}
It works for ${minutes} minutes. Do not share it with anyone.
If you did not ask for this, ignore this email. Your password has not changed.
`,
  };
}
