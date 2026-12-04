import { after } from 'next/server';

/**
 * Runs `task` after the response has been sent (Next.js after()), so slow or
 * failing follow-up work, like the CRM push, never delays or breaks what the
 * user sees. Outside a request (scripts), it falls back to running detached.
 * Errors are logged, never thrown.
 */
export function runAfterResponse(name: string, task: () => Promise<unknown>): void {
  const safe = () => task().catch((err) => console.error(`[after] ${name} failed:`, err instanceof Error ? err.message : err));
  try {
    after(safe);
  } catch {
    void Promise.resolve().then(safe);
  }
}
