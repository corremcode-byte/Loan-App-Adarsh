/**
 * The submission key: one id per filled-in application form, made by the
 * browser when the wizard starts and kept with the draft (app/apply/page.tsx).
 * POST /api/applications stores it with a unique index, so the same form sent
 * twice (a double click, a retry after a timeout, the back button) returns the
 * application already stored instead of creating a second one, and is never
 * pushed to the CRM again.
 */

/** A UUID or similar: 16 to 64 letters, digits, `-` and `_`. */
export const SUBMISSION_KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function isValidSubmissionKey(value: unknown): value is string {
  return typeof value === 'string' && SUBMISSION_KEY_RE.test(value);
}

/** A new key, in the browser or on the server. */
export function newSubmissionKey(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Older browsers: 16 random bytes as hex.
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** MongoDB's duplicate-key error (11000) on the submissionKey index. */
export function isDuplicateSubmissionKeyError(err: unknown): boolean {
  const e = err as { code?: number; keyPattern?: Record<string, unknown>; message?: string } | null;
  if (!e || e.code !== 11000) return false;
  return Boolean(e.keyPattern?.submissionKey) || /submissionKey/.test(e.message || '');
}
