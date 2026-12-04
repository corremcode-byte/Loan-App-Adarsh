/**
 * A local stand-in for the Lender CRM intake, following
 * docs/EXTERNAL_INTAKE.md (contract v4):
 *   POST /leads/external-intake                       the application
 *   POST /leads/external-intake/:externalId/documents one document (multipart)
 * x-api-key, optional signature, idempotency on externalId (201 first, then
 * 200 alreadyExisted) and on clientDocumentId (201, then 200
 * alreadyReceived), and switchable failure modes. Records every request.
 */
import http from 'http';
import crypto from 'crypto';
import type { AddressInfo } from 'net';

export type FakeCrmMode = 'up' | 'down' | 'validation' | 'rate-limited';
/** Documents only: 'down' = 503, 'verified' = 409 (already verified in the CRM), 'reject' = 400. */
export type FakeCrmDocumentsMode = 'up' | 'down' | 'verified' | 'reject';

export interface FakeCrmDocument {
  id: string;
  kind: string;
  clientDocumentId: string;
  filename: string;
  contentType: string;
  size: number;
  sha256: string;
}

export interface FakeCrm {
  url: string;
  apiKey: string;
  mode: FakeCrmMode;
  documentsMode: FakeCrmDocumentsMode;
  /** When set, requests must be signed with it, like the CRM with LOS_INTAKE_HMAC_SECRET. */
  hmacSecret: string | null;
  leads: Map<string, { id: string; body: Record<string, unknown> }>;
  /** externalId -> the documents stored for that lead. */
  documents: Map<string, FakeCrmDocument[]>;
  requests: Array<{ path: string; headers: http.IncomingHttpHeaders; raw: string }>;
  close: () => Promise<void>;
}

const DOCUMENTS_PATH = /^\/leads\/external-intake\/([^/]+)\/documents$/;

export async function startFakeCrm(): Promise<FakeCrm> {
  const crm = {
    url: '', apiKey: crypto.randomBytes(24).toString('hex'), mode: 'up' as FakeCrmMode, documentsMode: 'up' as FakeCrmDocumentsMode,
    hmacSecret: null as string | null, leads: new Map(), documents: new Map(), requests: [] as FakeCrm['requests'],
  } as FakeCrm;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', async () => {
      const rawBuffer = Buffer.concat(chunks);
      const path = (req.url || '').split('?')[0];
      const docMatch = DOCUMENTS_PATH.exec(path);
      crm.requests.push({ path, headers: req.headers, raw: docMatch ? '' : rawBuffer.toString('utf8') });
      const reply = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(JSON.stringify(body));
      };
      if (crm.mode === 'down') return reply(503, { error: 'lead service unavailable' });
      if (crm.mode === 'rate-limited') return reply(429, { error: 'Too many intake requests for this API key.' }, { 'retry-after': '120' });
      if (req.headers['x-api-key'] !== crm.apiKey) return reply(401, { error: 'Invalid or missing API key' });

      const checkSignature = (signed: string) => {
        if (!crm.hmacSecret) return null;
        const ts = String(req.headers['x-timestamp'] || '');
        const sig = String(req.headers['x-signature'] || '');
        if (!ts || !sig) return 'missing-header';
        if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return 'stale-timestamp';
        const expected = crypto.createHmac('sha256', crm.hmacSecret).update(`${ts}.${signed}`).digest('hex');
        return sig === expected ? null : 'bad-signature';
      };

      if (docMatch) {
        const externalId = decodeURIComponent(docMatch[1]);
        if (crm.documentsMode === 'down') return reply(503, { error: 'lead service unavailable' });
        let form: FormData;
        try {
          form = await new Response(rawBuffer, { headers: { 'content-type': String(req.headers['content-type'] || '') } }).formData();
        } catch {
          return reply(400, { error: 'No file uploaded' });
        }
        const kind = String(form.get('kind') || '');
        const clientDocumentId = String(form.get('clientDocumentId') || '');
        const orgUid = String(form.get('orgUid') || ''); // P6: the org is sent and signed
        const file = form.get('file');
        if (!file || typeof file === 'string') return reply(400, { error: 'No file uploaded' });
        const bytes = Buffer.from(await (file as File).arrayBuffer());
        const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
        const sigProblem = checkSignature(`${externalId}.${kind}.${clientDocumentId}.${sha256}.${orgUid}`);
        if (sigProblem) return reply(401, { error: 'Invalid or missing request signature', reason: sigProblem });
        if (!orgUid) return reply(422, { error: 'orgUid is required', code: 'ORG_REQUIRED' });
        // The CRM looks the lead up in the signed org only: another org's lead does not exist there.
        if (!crm.leads.has(externalId) || crm.leads.get(externalId)!.body.orgUid !== orgUid) return reply(404, { error: 'No lead for this externalId.' });
        if (crm.documentsMode === 'reject') return reply(400, { error: 'The file is not a real PDF, JPG or PNG (its content does not match any of them).' });
        const list = crm.documents.get(externalId) || [];
        const existing = list.find((d) => d.clientDocumentId === clientDocumentId);
        if (existing) return reply(200, { document: { id: existing.id, documentType: existing.kind, status: 'uploaded' }, alreadyReceived: true });
        if (crm.documentsMode === 'verified') {
          return reply(409, { error: 'This document is already verified in the CRM and is not replaced.', code: 'already_verified' });
        }
        const doc: FakeCrmDocument = {
          id: crypto.randomUUID(), kind, clientDocumentId, filename: (file as File).name, contentType: (file as File).type, size: bytes.length, sha256,
        };
        crm.documents.set(externalId, [...list, doc]);
        return reply(201, { document: { id: doc.id, documentType: kind, status: 'uploaded' }, alreadyReceived: false });
      }

      const raw = rawBuffer.toString('utf8');
      const sigProblem = checkSignature(raw);
      if (sigProblem) return reply(401, { error: 'Invalid or missing request signature', reason: sigProblem });
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw); } catch { return reply(400, { error: 'bad json' }); }
      if (crm.mode === 'validation') {
        return reply(400, {
          error: 'Validation failed: address.pincode, gender',
          errors: { 'address.pincode': ['The pincode field must be a valid 6-digit pincode.'], gender: ['The gender field must be one of: male, female, other.'] },
        });
      }
      if (!body.orgUid) return reply(422, { error: 'orgUid is required', code: 'ORG_REQUIRED' }); // P6, as the CRM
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
