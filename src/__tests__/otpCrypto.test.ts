/**
 * Email OTP crypto (lib/otpCrypto.ts): codes are stored only as a keyed hash,
 * and the verified-email token can't be forged, reused for another email after
 * editing, or used after it expires.
 */
import {
  generateOtp, hashOtp, otpMatches, signEmailToken, verifyEmailToken, normalizeEmail, EMAIL_TOKEN_TTL_MS, OtpKeyMissingError,
} from '@/lib/otpCrypto';

const KEY = 'test-otp-signing-key-0123456789abcdef';

beforeEach(() => { process.env.OTP_SIGNING_KEY = KEY; });

describe('codes', () => {
  it('are 6 digits, leading zeros kept, and not all the same', () => {
    const codes = Array.from({ length: 200 }, generateOtp);
    for (const c of codes) expect(c).toMatch(/^\d{6}$/);
    expect(new Set(codes).size).toBeGreaterThan(150);
  });

  it('are stored as a hash that does not contain the code, bound to the email', () => {
    const h = hashOtp('Asha@Example.com', '042917');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain('042917');
    expect(hashOtp(' asha@example.com ', '042917')).toBe(h);
    expect(hashOtp('other@example.com', '042917')).not.toBe(h);
    expect(otpMatches('asha@example.com', '042917', h)).toBe(true);
    expect(otpMatches('asha@example.com', '042918', h)).toBe(false);
    expect(otpMatches('asha@example.com', '042917', 'abcd')).toBe(false);
  });

  it('depend on OTP_SIGNING_KEY', () => {
    const h = hashOtp('a@b.co', '123456');
    process.env.OTP_SIGNING_KEY = `${KEY}-rotated`;
    expect(hashOtp('a@b.co', '123456')).not.toBe(h);
  });
});

describe('verified-email token', () => {
  it('round-trips, normalising the email', () => {
    const now = Date.now();
    const r = verifyEmailToken(signEmailToken(' Asha@Example.COM ', now), now + 1000);
    expect(r).toEqual({ ok: true, email: 'asha@example.com', orgUid: '0578570a-d049-4f4a-99b4-d1b3dea67e20', verifiedAt: new Date(now) });
  });

  it('expires after the TTL', () => {
    const now = Date.now();
    const t = signEmailToken('a@b.co', now);
    expect(verifyEmailToken(t, now + EMAIL_TOKEN_TTL_MS - 1).ok).toBe(true);
    expect(verifyEmailToken(t, now + EMAIL_TOKEN_TTL_MS)).toEqual({ ok: false, reason: 'expired' });
  });

  it('refuses a missing, malformed, edited or foreign-key token', () => {
    expect(verifyEmailToken(undefined)).toEqual({ ok: false, reason: 'missing' });
    expect(verifyEmailToken('')).toEqual({ ok: false, reason: 'missing' });
    expect(verifyEmailToken('abc')).toEqual({ ok: false, reason: 'malformed' });
    const t = signEmailToken('a@b.co');
    const [body, sig] = t.split('.');
    const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), email: 'evil@b.co' })).toString('base64url');
    expect(verifyEmailToken(`${edited}.${sig}`)).toEqual({ ok: false, reason: 'bad-signature' });
    process.env.OTP_SIGNING_KEY = `${KEY}-other`;
    expect(verifyEmailToken(t)).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('is not interchangeable with a code hash', () => {
    const t = signEmailToken('a@b.co');
    expect(verifyEmailToken(`${t.split('.')[0]}.${Buffer.from(hashOtp('a@b.co', '123456'), 'hex').toString('base64url')}`).ok).toBe(false);
  });
});

describe('the key', () => {
  const env = process.env as Record<string, string | undefined>;
  const oldEnv = env.NODE_ENV;
  afterEach(() => { env.NODE_ENV = oldEnv; });

  it('is required in production', () => {
    delete process.env.OTP_SIGNING_KEY;
    env.NODE_ENV = 'production';
    expect(() => hashOtp('a@b.co', '123456')).toThrow(OtpKeyMissingError);
    expect(() => signEmailToken('a@b.co')).toThrow(OtpKeyMissingError);
  });

  it('falls back to a per-process random key outside production', () => {
    delete process.env.OTP_SIGNING_KEY;
    env.NODE_ENV = 'test';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const t = signEmailToken('a@b.co');
    expect(verifyEmailToken(t).ok).toBe(true);
    warn.mockRestore();
  });

  it('normalizeEmail trims and lower-cases', () => {
    expect(normalizeEmail('  A.B@Ex.COM ')).toBe('a.b@ex.com');
  });
});
