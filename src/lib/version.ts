/**
 * The LOS version, shown under the wordmark (like the LMS). next.config.ts puts package.json's
 * "version" into NEXT_PUBLIC_APP_VERSION at build time; never hardcode it here.
 */
export const APP_VERSION: string = process.env.NEXT_PUBLIC_APP_VERSION || 'dev';
