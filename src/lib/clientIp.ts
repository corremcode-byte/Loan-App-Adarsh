/**
 * The applicant's IP address, for the OTP rate limits. Behind the production
 * reverse proxy (nginx) the client is the first X-Forwarded-For entry; the
 * proxy must set that header itself (proxy_set_header X-Forwarded-For
 * $remote_addr) so a client can't choose its own value. Without the header
 * every request counts as one "unknown" client, which only makes limits stricter.
 */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  const ip = first || request.headers.get('x-real-ip')?.trim() || 'unknown';
  return ip.slice(0, 64);
}
