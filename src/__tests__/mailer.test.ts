/**
 * The OTP mailer (lib/mailer.ts): SMTP settings from env, sender MAIL_FROM;
 * without SMTP_HOST the code is printed to the console in dev only, never in
 * production. nodemailer is mocked: nothing is sent.
 */
const mockSendMail = jest.fn(async () => ({ messageId: 'x' }));
const mockCreateTransport = jest.fn(() => ({ sendMail: mockSendMail }));
jest.mock('nodemailer', () => ({ __esModule: true, default: { createTransport: mockCreateTransport } }));

import { sendOtpEmail, usesConsoleMail, MailNotConfiguredError } from '@/lib/mailer';

const env = process.env as Record<string, string | undefined>;
const SMTP = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'];
const saved = Object.fromEntries([...SMTP, 'NODE_ENV'].map((k) => [k, env[k]]));

beforeEach(() => {
  for (const k of SMTP) delete env[k];
  mockSendMail.mockClear();
  mockCreateTransport.mockClear();
});
afterAll(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete env[k]; else env[k] = v; } });

it('dev without SMTP_HOST: prints the code, sends nothing', async () => {
  env.NODE_ENV = 'development';
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  expect(usesConsoleMail()).toBe(true);
  await sendOtpEmail('a@example.com', '123456');
  expect(log).toHaveBeenCalledWith(expect.stringContaining('123456'));
  expect(mockCreateTransport).not.toHaveBeenCalled();
  log.mockRestore();
});

it('production without SMTP: an error, and the code is never printed', async () => {
  env.NODE_ENV = 'production';
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  expect(usesConsoleMail()).toBe(false);
  await expect(sendOtpEmail('a@example.com', '123456')).rejects.toThrow(MailNotConfiguredError);
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
});

it('with SMTP: sends from MAIL_FROM with the configured server', async () => {
  env.NODE_ENV = 'production';
  Object.assign(env, { SMTP_HOST: 'smtp.example.test', SMTP_PORT: '465', SMTP_SECURE: 'true', SMTP_USER: 'noreply@example.test', SMTP_PASS: 'not-a-real-password', MAIL_FROM: 'Test <noreply@example.test>' });
  await sendOtpEmail('a@example.com', '042917');
  expect(mockCreateTransport).toHaveBeenCalledWith(expect.objectContaining({
    host: 'smtp.example.test', port: 465, secure: true, auth: { user: 'noreply@example.test', pass: 'not-a-real-password' },
  }));
  expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({ from: 'Test <noreply@example.test>', to: 'a@example.com' }));
  const sent = (mockSendMail.mock.calls[0] as unknown as [{ text: string; subject: string }])[0];
  expect(sent.text).toContain('042917');
  expect(sent.text).toContain('10 minutes');
});

it('SMTP_HOST set but other settings missing: names what is missing', async () => {
  env.NODE_ENV = 'development';
  env.SMTP_HOST = 'smtp.example.test';
  await expect(sendOtpEmail('a@example.com', '123456')).rejects.toThrow(/SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM/);
});
