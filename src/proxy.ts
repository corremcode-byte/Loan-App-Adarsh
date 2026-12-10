import { NextResponse, type NextRequest } from 'next/server';
import { homeSlugRedirect } from '@/lib/homeOrg';

/**
 * The home org has no slug in its links (lib/homeOrg.ts), so /<home slug>/...
 * moves for good (301) to the same page without it, query string kept:
 * /correm -> /, /correm/apply -> /apply, /correm/emi-calculator -> /emi-calculator.
 */
export function proxy(request: NextRequest) {
  const target = homeSlugRedirect(request.nextUrl.pathname);
  if (!target) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = target;
  return NextResponse.redirect(url, 301);
}

export const config = {
  // Pages only: not the APIs, Next's own files or files with an extension (favicon.ico, images).
  matcher: ['/((?!api/|_next/|.*\\.[a-zA-Z0-9]+$).*)'],
};
