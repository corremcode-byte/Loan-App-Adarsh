import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { retryDueApplications } from '@/lib/crmSync';

/**
 * POST /api/integrations/crm/retry — for a server cron.
 *
 * Retries every application whose CRM push is pending or failed and may still
 * be retried (not a CRM validation failure, fewer than 10 tries, backoff
 * passed). Protected by the x-cron-secret header, which must equal
 * CRM_RETRY_CRON_SECRET (at least 32 characters). Without that variable the
 * route is off (503).
 *
 *   curl -X POST -H "x-cron-secret: $CRM_RETRY_CRON_SECRET" https://<los>/api/integrations/crm/retry
 */
const MIN_SECRET_LENGTH = 32;

function sameSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const expected = process.env.CRM_RETRY_CRON_SECRET || '';
  if (expected.length < MIN_SECRET_LENGTH) {
    return NextResponse.json({ error: 'CRM retry is not configured' }, { status: 503 });
  }
  const provided = request.headers.get('x-cron-secret') || '';
  if (!provided || !sameSecret(provided, expected)) {
    return NextResponse.json({ error: 'Invalid or missing x-cron-secret' }, { status: 401 });
  }

  const summary = await retryDueApplications();
  return NextResponse.json(summary);
}
