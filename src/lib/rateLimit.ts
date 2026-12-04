import OtpRateLimit from '@/models/OtpRateLimit';

export interface RateLimitResult { allowed: boolean; count: number; retryAfterSeconds: number }

/**
 * Counts one hit on `key` in the current fixed window and says whether it is
 * within `limit`. The hit is counted even when refused, so hammering a limit
 * never resets it.
 */
export async function hitRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitResult> {
  const windowStart = new Date(Math.floor(now / windowMs) * windowMs);
  const windowEnd = windowStart.getTime() + windowMs;
  const filter = { key, windowStart };
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowEnd) } };
  let doc;
  try {
    doc = await OtpRateLimit.findOneAndUpdate(filter, update, { upsert: true, new: true });
  } catch (err) {
    // Two first hits at once: one upsert wins the unique index, the other retries as an update.
    if ((err as { code?: number })?.code !== 11000) throw err;
    doc = await OtpRateLimit.findOneAndUpdate(filter, update, { new: true });
  }
  const count = doc?.count ?? limit + 1;
  return { allowed: count <= limit, count, retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - now) / 1000)) };
}
