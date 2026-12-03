/** The email OTP rules, in one place (lib/emailOtp.ts, the mailer and the form use them). */
export const OTP_TTL_MINUTES = 10;
export const OTP_TTL_MS = OTP_TTL_MINUTES * 60 * 1000;
/** Codes checked per OTP; then it is gone and a new one must be requested. */
export const MAX_ATTEMPTS = 5;
/** Minimum gap between two sends to one email. */
export const RESEND_GAP_SECONDS = 60;

const HOUR = 60 * 60 * 1000;
/** Fixed-window limits (lib/rateLimit.ts). */
export const LIMITS = {
  sendPerEmail: { limit: 5, windowMs: HOUR },
  sendPerIp: { limit: 20, windowMs: HOUR },
  verifyPerIp: { limit: 60, windowMs: HOUR },
} as const;
