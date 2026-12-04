/**
 * Email OTP for the apply form: send a 6-digit code, verify it, and hand out
 * the signed token POST /api/applications requires (lib/otpCrypto.ts).
 *
 * Rules (lib/emailOtpPolicy.ts): a code lives 10 minutes; at most 5 codes are
 * checked against it, then it is gone; at least 60 s between two sends to one
 * email; fixed-window limits per email and per IP. Only a hash of the code is
 * stored. Callers connect to MongoDB first.
 */
import EmailOtp from '@/models/EmailOtp';
import { hitRateLimit } from '@/lib/rateLimit';
import { sendOtpEmail, usesConsoleMail, MailNotConfiguredError } from '@/lib/mailer';
import { generateOtp, hashOtp, normalizeEmail, otpMatches, signEmailToken, OTP_LENGTH } from '@/lib/otpCrypto';
import { CORREM_ORG_UID } from '@/lib/orgIds';
import { isCrmEmail } from '@/lib/crmRules';
import { LIMITS, MAX_ATTEMPTS, OTP_TTL_MS, RESEND_GAP_SECONDS } from '@/lib/emailOtpPolicy';

export type OtpFailure = { ok: false; status: number; code: string; error: string; retryAfterSeconds?: number };
export type SendResult = { ok: true; resendAfterSeconds: number; expiresInSeconds: number; deliveredToConsole: boolean } | OtpFailure;
export type VerifyResult = { ok: true; token: string; email: string } | OtpFailure;

const fail = (status: number, code: string, error: string, retryAfterSeconds?: number): OtpFailure =>
  ({ ok: false, status, code, error, ...(retryAfterSeconds ? { retryAfterSeconds } : {}) });

const tooMany = (retryAfterSeconds: number) =>
  fail(429, 'RATE_LIMITED', 'Too many requests. Please wait a while and try again.', retryAfterSeconds);

const resendWait = (lastSentAt: Date, now: number) =>
  Math.max(1, Math.ceil((lastSentAt.getTime() + RESEND_GAP_SECONDS * 1000 - now) / 1000));

function validEmail(email: unknown): email is string {
  return typeof email === 'string' && email.length <= 254 && isCrmEmail(email);
}

export async function sendEmailOtp(rawEmail: unknown, ip: string, now = Date.now()): Promise<SendResult> {
  if (!validEmail(rawEmail)) return fail(400, 'INVALID_EMAIL', 'Enter a valid email address (e.g. name@example.com).');
  const email = normalizeEmail(rawEmail);

  const byIp = await hitRateLimit(`send:ip:${ip}`, LIMITS.sendPerIp.limit, LIMITS.sendPerIp.windowMs, now);
  if (!byIp.allowed) return tooMany(byIp.retryAfterSeconds);

  // The 60 s gap first, so a too-early resend doesn't use up the hourly quota.
  const current = await EmailOtp.findOne({ email }).lean();
  if (current && now - current.lastSentAt.getTime() < RESEND_GAP_SECONDS * 1000) {
    return fail(429, 'RESEND_TOO_SOON', `Please wait ${resendWait(current.lastSentAt, now)} seconds before requesting another code.`, resendWait(current.lastSentAt, now));
  }
  const byEmail = await hitRateLimit(`send:email:${email}`, LIMITS.sendPerEmail.limit, LIMITS.sendPerEmail.windowMs, now);
  if (!byEmail.allowed) return tooMany(byEmail.retryAfterSeconds);

  // A new code replaces the old one. The filter makes the 60 s gap hold for two
  // requests at once too: the second one finds no match, its upsert hits the
  // unique email index, and it is refused.
  const code = generateOtp();
  const codeHash = hashOtp(email, code);
  try {
    await EmailOtp.findOneAndUpdate(
      { email, lastSentAt: { $lte: new Date(now - RESEND_GAP_SECONDS * 1000) } },
      { $set: { codeHash, attempts: 0, expiresAt: new Date(now + OTP_TTL_MS), lastSentAt: new Date(now) } },
      { upsert: true }
    );
  } catch (err) {
    if ((err as { code?: number })?.code !== 11000) throw err;
    const winner = await EmailOtp.findOne({ email }).lean();
    const wait = winner ? resendWait(winner.lastSentAt, now) : RESEND_GAP_SECONDS;
    return fail(429, 'RESEND_TOO_SOON', `Please wait ${wait} seconds before requesting another code.`, wait);
  }

  try {
    await sendOtpEmail(email, code);
  } catch (err) {
    // Not sent: forget this code, so the applicant can ask again at once.
    await EmailOtp.deleteOne({ email, codeHash });
    if (err instanceof MailNotConfiguredError) {
      console.error('[otp] email is not configured:', err.message);
      return fail(503, 'EMAIL_UNAVAILABLE', 'We could not send the code right now. Please try again later.');
    }
    console.error('[otp] sending the code failed:', err instanceof Error ? err.message : err);
    return fail(502, 'EMAIL_SEND_FAILED', 'We could not send the code. Please check the address and try again.');
  }
  return { ok: true, resendAfterSeconds: RESEND_GAP_SECONDS, expiresInSeconds: OTP_TTL_MS / 1000, deliveredToConsole: usesConsoleMail() };
}

export async function verifyEmailOtp(
  rawEmail: unknown, rawCode: unknown, ip: string, now = Date.now(), orgUid: string = CORREM_ORG_UID,
): Promise<VerifyResult> {
  if (!validEmail(rawEmail)) return fail(400, 'INVALID_EMAIL', 'Enter a valid email address (e.g. name@example.com).');
  if (typeof rawCode !== 'string' || !new RegExp(`^\\d{${OTP_LENGTH}}$`).test(rawCode)) {
    return fail(400, 'INVALID_CODE', `Enter the ${OTP_LENGTH}-digit code from the email.`);
  }
  const email = normalizeEmail(rawEmail);

  const byIp = await hitRateLimit(`verify:ip:${ip}`, LIMITS.verifyPerIp.limit, LIMITS.verifyPerIp.windowMs, now);
  if (!byIp.allowed) return tooMany(byIp.retryAfterSeconds);

  // The attempt is counted BEFORE the code is compared, atomically, so even
  // many guesses sent at once get at most MAX_ATTEMPTS comparisons.
  const otp = await EmailOtp.findOneAndUpdate(
    { email, attempts: { $lt: MAX_ATTEMPTS }, expiresAt: { $gt: new Date(now) } },
    { $inc: { attempts: 1 } },
    { new: true }
  ).lean();
  if (!otp) {
    const left = await EmailOtp.findOne({ email }).lean();
    if (left && left.attempts >= MAX_ATTEMPTS && left.expiresAt.getTime() > now) {
      await EmailOtp.deleteOne({ _id: left._id });
      return fail(429, 'TOO_MANY_ATTEMPTS', 'Too many incorrect codes. Please request a new code.');
    }
    return fail(400, 'CODE_EXPIRED', 'This code has expired or was not requested. Please request a new code.');
  }

  if (otpMatches(email, rawCode, otp.codeHash)) {
    // Single use: only the request that removes it gets the token.
    const removed = await EmailOtp.deleteOne({ _id: otp._id, codeHash: otp.codeHash });
    if (removed.deletedCount !== 1) return fail(400, 'CODE_EXPIRED', 'This code has already been used. Please request a new code.');
    return { ok: true, token: signEmailToken(email, now, orgUid), email };
  }

  const remaining = MAX_ATTEMPTS - otp.attempts;
  if (remaining <= 0) {
    await EmailOtp.deleteOne({ _id: otp._id });
    return fail(429, 'TOO_MANY_ATTEMPTS', 'Too many incorrect codes. Please request a new code.');
  }
  return fail(400, 'WRONG_CODE', `Incorrect code. ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`);
}
