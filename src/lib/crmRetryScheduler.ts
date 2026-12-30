/**
 * The CRM retry inside LOS (replaces the Hostinger cron /etc/cron.d/correm-los-crm-retry on liveserver04): every
 * LOS_CRM_RETRY_INTERVAL_MIN minutes (default 10 in suite mode; off in standalone mode unless set, because Hostinger
 * still has its cron) it runs the same work as POST /api/integrations/crm/retry: due applications, then due documents.
 * One run at a time; a failed run only logs counts (never applicant data). Started by src/instrumentation.ts.
 */
import { retryDueApplications } from '@/lib/crmSync';
import { retryDueDocuments } from '@/lib/crmDocumentSync';
import { suiteEnabled } from '@/lib/suite/config';

export function retryIntervalMs(env: Record<string, string | undefined> = process.env): number | null {
  const raw = (env.LOS_CRM_RETRY_INTERVAL_MIN || '').trim();
  if (raw === '0' || raw.toLowerCase() === 'off') return null;
  const min = raw ? Number(raw) : suiteEnabled(env) ? 10 : NaN;
  return Number.isFinite(min) && min >= 1 && min <= 1440 ? min * 60_000 : null;
}

let running = false;

/** One pass; skipped while the previous one is still running. Returns null when skipped. */
export async function runCrmRetryOnce(): Promise<{ applications: unknown; documents: unknown } | null> {
  if (running) return null;
  running = true;
  try {
    const applications = await retryDueApplications();
    const documents = await retryDueDocuments();
    return { applications, documents };
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startCrmRetryScheduler(): boolean {
  const every = retryIntervalMs();
  if (!every || timer) return false;
  const tick = () => {
    runCrmRetryOnce()
      .then((r) => { if (r) console.log('[crm-retry]', JSON.stringify(r)); })
      .catch((e) => console.error('[crm-retry] run failed:', e instanceof Error ? e.name : 'error'));
  };
  timer = setInterval(tick, every);
  timer.unref?.();
  setTimeout(tick, 60_000).unref?.();
  console.log(`[crm-retry] in-app retry every ${every / 60_000} min`);
  return true;
}

export function stopCrmRetryScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
