/**
 * Sends the email OTP over SMTP (Hostinger; sender MAIL_FROM, e.g.
 * "Correm Advisory <noreply@corremadvisory.com>").
 *
 * Env: SMTP_HOST, SMTP_PORT, SMTP_SECURE ("true" for port 465), SMTP_USER,
 * SMTP_PASS, MAIL_FROM. Without SMTP_HOST, outside production only, the code
 * is printed to the server console instead; in production that is an error.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { OTP_TTL_MINUTES } from '@/lib/emailOtpPolicy';

export class MailNotConfiguredError extends Error {
  constructor(missing: string[]) {
    super(`Email is not configured: set ${missing.join(', ')}.`);
  }
}

let transporter: Transporter | null = null;
let transporterKey = '';

function smtpSettings() {
  const env = process.env;
  const missing = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'].filter((k) => !env[k]);
  return { missing, host: env.SMTP_HOST, port: Number(env.SMTP_PORT), secure: env.SMTP_SECURE === 'true', user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.MAIL_FROM };
}

/** True when the code goes to the console (dev without SMTP), not to the inbox. */
export function usesConsoleMail(): boolean {
  return !process.env.SMTP_HOST && process.env.NODE_ENV !== 'production';
}

function getTransporter(s: ReturnType<typeof smtpSettings>): Transporter {
  const key = `${s.host}|${s.port}|${s.secure}|${s.user}|${s.pass}`;
  if (!transporter || key !== transporterKey) {
    transporter = nodemailer.createTransport({
      host: s.host, port: s.port, secure: s.secure, auth: { user: s.user, pass: s.pass },
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    });
    transporterKey = key;
  }
  return transporter;
}

export async function sendOtpEmail(to: string, code: string): Promise<void> {
  if (usesConsoleMail()) {
    console.log(`[otp] (dev, no SMTP_HOST) email OTP for ${to}: ${code}`);
    return;
  }
  const s = smtpSettings();
  if (s.missing.length) throw new MailNotConfiguredError(s.missing);
  await getTransporter(s).sendMail({
    from: s.from,
    to,
    subject: `Your verification code: ${code}`,
    text: [
      `Your verification code is ${code}.`,
      '',
      `It is valid for ${OTP_TTL_MINUTES} minutes. Enter it on the loan application page to continue.`,
      'If you did not request this code, you can ignore this email.',
      '',
      'Correm Advisory',
    ].join('\n'),
    html: `<p>Your verification code is</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p>`
      + `<p>It is valid for ${OTP_TTL_MINUTES} minutes. Enter it on the loan application page to continue.</p>`
      + '<p>If you did not request this code, you can ignore this email.</p><p>Correm Advisory</p>',
  });
}
