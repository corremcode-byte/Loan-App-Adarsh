/**
 * The email OTP routes (POST /api/otp/email/send and /verify) on a throwaway
 * in-memory MongoDB. The mailer is mocked so the test can read the code that
 * would have been emailed. Covers: hash-only storage, 10-minute expiry, 5
 * wrong attempts, the 60 s resend gap, the per-email and per-IP limits, single
 * use, and the token that comes back.
 */
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';

jest.setTimeout(120_000);

const mockSent: Array<{ to: string; code: string }> = [];
let mockMailFails: Error | null = null;
jest.mock('@/lib/mailer', () => {
  const actual = jest.requireActual('@/lib/mailer');
  return {
    ...actual,
    usesConsoleMail: () => false,
    sendOtpEmail: jest.fn(async (to: string, code: string) => {
      if (mockMailFails) throw mockMailFails;
      mockSent.push({ to, code });
    }),
  };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let send: (req: Request) => Promise<Response>, verify: (req: Request) => Promise<Response>, EmailOtp: any, OtpRateLimit: any;
let otpLib: typeof import('@/lib/emailOtp');
let crypto: typeof import('@/lib/otpCrypto');

let ipCounter = 0;
const freshIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`;
const req = (path: string, body: unknown, ip: string) => new Request(`http://localhost${path}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `${ip}, 172.16.0.1` }, body: JSON.stringify(body),
});
const post = async (fn: (r: Request) => Promise<Response>, path: string, body: unknown, ip = freshIp()) => {
  const res = await fn(req(path, body, ip));
  return { status: res.status, body: await res.json(), headers: res.headers };
};
const sendOtp = (email: string, ip?: string) => post(send, '/api/otp/email/send', { email }, ip);
const verifyOtp = (email: string, otp: string, ip?: string) => post(verify, '/api/otp/email/verify', { email, otp }, ip);
const lastCodeFor = (email: string) => [...mockSent].reverse().find((m) => m.to === email)!.code;
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
let n = 0;
const newEmail = () => `applicant${++n}.${Date.now()}@example.com`;

beforeAll(async () => {
  process.env.OTP_SIGNING_KEY = 'test-otp-signing-key-0123456789abcdef';
  await startMemoryMongo();
  ({ POST: send } = await import('@/app/api/otp/email/send/route'));
  ({ POST: verify } = await import('@/app/api/otp/email/verify/route'));
  EmailOtp = (await import('@/models/EmailOtp')).default;
  OtpRateLimit = (await import('@/models/OtpRateLimit')).default;
  otpLib = await import('@/lib/emailOtp');
  crypto = await import('@/lib/otpCrypto');
  await (await import('@/lib/mongodb')).default();
  await EmailOtp.init();
  await OtpRateLimit.init();
});
afterAll(async () => { await stopMemoryMongo(); });
beforeEach(() => { mockMailFails = null; });

describe('send', () => {
  it('emails a 6-digit code and stores only its hash, for 10 minutes', async () => {
    const email = newEmail();
    const before = Date.now();
    const r = await sendOtp(`  ${email.toUpperCase()} `);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ success: true, resendAfterSeconds: 60, expiresInSeconds: 600 });
    expect(JSON.stringify(r.body)).not.toMatch(/\d{6}/);
    const code = lastCodeFor(email);
    expect(code).toMatch(/^\d{6}$/);
    const stored = await EmailOtp.findOne({ email }).lean();
    expect(stored.codeHash).toBe(crypto.hashOtp(email, code));
    expect(JSON.stringify(stored)).not.toContain(code);
    expect(stored.attempts).toBe(0);
    const ttl = stored.expiresAt.getTime() - before;
    expect(ttl).toBeGreaterThan(9.9 * 60_000);
    expect(ttl).toBeLessThanOrEqual(10 * 60_000 + 1000);
  });

  it('refuses an invalid email', async () => {
    for (const email of ['', 'not-an-email', 'a@b', 42, null]) {
      const r = await post(send, '/api/otp/email/send', { email });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('INVALID_EMAIL');
    }
    expect((await send(new Request('http://localhost/x', { method: 'POST', body: '{bad' }))).status).toBe(400);
  });

  it('waits 60 s between two sends to one email, then sends a new code that replaces the old', async () => {
    const email = newEmail();
    const t0 = Date.now();
    expect((await otpLib.sendEmailOtp(email, freshIp(), t0)).ok).toBe(true);
    const first = lastCodeFor(email);
    const early = await otpLib.sendEmailOtp(email, freshIp(), t0 + 30_000);
    expect(early).toMatchObject({ ok: false, status: 429, code: 'RESEND_TOO_SOON', retryAfterSeconds: 30 });
    expect((await otpLib.sendEmailOtp(email, freshIp(), t0 + 60_000)).ok).toBe(true);
    const second = lastCodeFor(email);
    const stored = await EmailOtp.findOne({ email }).lean();
    expect(stored.codeHash).toBe(crypto.hashOtp(email, second));
    if (first !== second) expect(crypto.otpMatches(email, first, stored.codeHash)).toBe(false);
  });

  it('two sends at the same moment: one code, the other is refused', async () => {
    const email = newEmail();
    const now = Date.now();
    const results = await Promise.all([otpLib.sendEmailOtp(email, freshIp(), now), otpLib.sendEmailOtp(email, freshIp(), now)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ status: 429, code: 'RESEND_TOO_SOON' });
    expect(await EmailOtp.countDocuments({ email })).toBe(1);
  });

  it('at most 5 sends per email per hour', async () => {
    const email = newEmail();
    const hour = 60 * 60 * 1000;
    const t0 = Math.floor(Date.now() / hour) * hour + 1000;
    for (let i = 0; i < 5; i++) expect((await otpLib.sendEmailOtp(email, freshIp(), t0 + i * 61_000)).ok).toBe(true);
    expect(await otpLib.sendEmailOtp(email, freshIp(), t0 + 5 * 61_000)).toMatchObject({ ok: false, status: 429, code: 'RATE_LIMITED' });
    expect((await otpLib.sendEmailOtp(email, freshIp(), t0 + hour)).ok).toBe(true);
  });

  it('at most 20 sends per IP per hour (the first X-Forwarded-For entry)', async () => {
    const ip = freshIp();
    for (let i = 0; i < 20; i++) expect((await sendOtp(newEmail(), ip)).status).toBe(200);
    const r = await sendOtp(newEmail(), ip);
    expect(r.status).toBe(429);
    expect(r.body.code).toBe('RATE_LIMITED');
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await sendOtp(newEmail(), freshIp())).status).toBe(200);
  });

  it('a failed email removes the code, so the applicant can ask again at once', async () => {
    const email = newEmail();
    mockMailFails = new Error('SMTP down');
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const r = await sendOtp(email);
    err.mockRestore();
    expect(r.status).toBe(502);
    expect(await EmailOtp.countDocuments({ email })).toBe(0);
    mockMailFails = null;
    expect((await sendOtp(email)).status).toBe(200);
  });
});

describe('verify', () => {
  it('the right code returns a token for that email, once', async () => {
    const email = newEmail();
    await sendOtp(email);
    const code = lastCodeFor(email);
    const r = await verifyOtp(email.toUpperCase(), code);
    expect(r.status).toBe(200);
    expect(r.body.email).toBe(email);
    expect(crypto.verifyEmailToken(r.body.token)).toMatchObject({ ok: true, email });
    expect(await EmailOtp.countDocuments({ email })).toBe(0);
    const again = await verifyOtp(email, code);
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('CODE_EXPIRED');
  });

  it('a wrong code says how many attempts are left; the 5th wrong one ends the code', async () => {
    const email = newEmail();
    await sendOtp(email);
    const code = lastCodeFor(email);
    for (let left = 4; left >= 1; left--) {
      const r = await verifyOtp(email, wrong(code));
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: 'WRONG_CODE', error: expect.stringContaining(`${left} attempt`) });
    }
    const fifth = await verifyOtp(email, wrong(code));
    expect(fifth.status).toBe(429);
    expect(fifth.body.code).toBe('TOO_MANY_ATTEMPTS');
    // Even the right code is refused now: a new one must be requested.
    expect((await verifyOtp(email, code)).status).toBe(400);
    expect(await EmailOtp.countDocuments({ email })).toBe(0);
  });

  it('many guesses at once get at most 5 comparisons', async () => {
    const email = newEmail();
    await sendOtp(email);
    const code = lastCodeFor(email);
    const guesses = Array.from({ length: 30 }, (_, i) => String(i).padStart(6, '9')).filter((g) => g !== code);
    const results = await Promise.all(guesses.map((g) => verifyOtp(email, g)));
    expect(results.filter((r) => r.body.code === 'WRONG_CODE').length).toBeLessThanOrEqual(4);
    expect(results.every((r) => r.status !== 200)).toBe(true);
    expect((await verifyOtp(email, code)).status).not.toBe(200);
  });

  it('an expired code is refused', async () => {
    const email = newEmail();
    const t0 = Date.now();
    await otpLib.sendEmailOtp(email, freshIp(), t0);
    const code = lastCodeFor(email);
    expect(await otpLib.verifyEmailOtp(email, code, freshIp(), t0 + 10 * 60_000)).toMatchObject({ ok: false, status: 400, code: 'CODE_EXPIRED' });
  });

  it('a code for one email does not verify another', async () => {
    const a = newEmail();
    const b = newEmail();
    await sendOtp(a);
    await sendOtp(b);
    expect((await verifyOtp(b, lastCodeFor(a))).status).toBe(lastCodeFor(a) === lastCodeFor(b) ? 200 : 400);
  });

  it('refuses a malformed code or email without touching the OTP', async () => {
    const email = newEmail();
    await sendOtp(email);
    for (const otp of ['12345', '1234567', 'abcdef', '', 123456]) {
      const r = await post(verify, '/api/otp/email/verify', { email, otp });
      expect(r.status).toBe(400);
      expect(r.body.code).toBe('INVALID_CODE');
    }
    expect((await EmailOtp.findOne({ email }).lean()).attempts).toBe(0);
  });

  it('at most 60 checks per IP per hour', async () => {
    const ip = freshIp();
    const hour = 60 * 60 * 1000;
    const t0 = Math.floor(Date.now() / hour) * hour + 1000;
    for (let i = 0; i < 60; i++) await otpLib.verifyEmailOtp(newEmail(), '123456', ip, t0);
    expect(await otpLib.verifyEmailOtp(newEmail(), '123456', ip, t0)).toMatchObject({ ok: false, status: 429, code: 'RATE_LIMITED' });
  });
});
