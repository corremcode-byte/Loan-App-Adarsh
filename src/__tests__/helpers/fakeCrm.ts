/**
 * A local stand-in for the Lender CRM intake (POST /leads/external-intake),
 * following docs/EXTERNAL_INTAKE.md: x-api-key, optional signature,
 * idempotency on externalId (201 first, then 200 alreadyExisted), and
 * switchable failure modes. Records every request it receives.
 */
import http from 'http';
import crypto from 'crypto';
import type { AddressInfo } from 'net';

export type FakeCrmMode = 'up' | 'down' | 'validation' | 'rate-limited';

export interface FakeCrm {
  url: string;
  apiKey: string;
  mode: FakeCrmMode;
  /** When set, requests must be signed with it, like the CRM with LOS_INTAKE_HMAC_SECRET. */
  hmacSecret: string | null;
  leads: Map<string, { id: string; body: Record<string, unknown> }>;
  requests: Array<{ headers: http.IncomingHttpHeaders; raw: string }>;
  close: () => Promise<void>;
}

export async function startFakeCrm(): Promise<FakeCrm> {
  const crm = {
    url: '', apiKey: crypto.randomBytes(24).toString('hex'), mode: 'up' as FakeCrmMode, hmacSecret: null as string | null,
    leads: new Map(), requests: [] as FakeCrm['requests'],
  } as FakeCrm;

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      crm.requests.push({ headers: req.headers, raw });
      const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(JSON.stringify(body));
      };
      if (crm.mode === 'down') return reply(503, { error: 'lead service unavailable' });
      if (crm.mode === 'rate-limited') return reply(429, { error: 'Too many intake requests for this API key.' }, { 'retry-after': '120' });
      if (req.headers['x-api-key'] !== crm.apiKey) return reply(401, { error: 'Invalid or missing API key' });
      if (crm.hmacSecret) {
        const ts = String(req.headers['x-timestamp'] || '');
        const sig = String(req.headers['x-signature'] || '');
        const expected = crypto.createHmac('sha256', crm.hmacSecret).update(`${ts}.${raw}`).digest('hex');
        if (!ts || !sig) return reply(401, { error: 'Invalid or missing request signature', reason: 'missing-header' });
        if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return reply(401, { error: 'Invalid or missing request signature', reason: 'stale-timestamp' });
        if (sig !== expected) return reply(401, { error: 'Invalid or missing request signature', reason: 'bad-signature' });
      }
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); } catch { return reply(400, { error: 'bad json' }); }
      if (crm.mode === 'validation') {
        return reply(400, {
          error: 'Validation failed: address.pincode, gender',
          errors: { 'address.pincode': ['The pincode field must be a valid 6-digit pincode.'], gender: ['The gender field must be one of: male, female, other.'] },
        });
      }
      if (!body.externalId) return reply(400, { error: 'externalId is required: send the LOS application id, so a retry never creates a second lead.' });
      const existing = crm.leads.get(String(body.externalId));
      if (existing) return reply(200, { lead: { id: existing.id }, autoRejected: false, alreadyExisted: true });
      const id = crypto.randomUUID();
      crm.leads.set(String(body.externalId), { id, body });
      return reply(201, { lead: { id }, autoRejected: false, alreadyExisted: false });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  crm.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/leads/external-intake`;
  crm.close = () => new Promise((resolve) => server.close(() => resolve()));
  return crm;
}
