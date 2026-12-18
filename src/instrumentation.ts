/**
 * Next.js start-up hook (server only). Starts the in-app CRM retry (lib/crmRetryScheduler.ts) in the Node.js runtime;
 * it stays off unless suite mode is on or LOS_CRM_RETRY_INTERVAL_MIN is set, so Hostinger (cron) is unchanged.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { startCrmRetryScheduler } = await import('@/lib/crmRetryScheduler');
  startCrmRetryScheduler();
}
