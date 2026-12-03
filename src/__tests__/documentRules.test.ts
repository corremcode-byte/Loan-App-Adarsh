/**
 * The document rules the form and the server share (lib/documentRules.ts),
 * and the CRM document client (lib/crmClient.ts).
 */
import crypto from 'crypto';
import {
  CRM_MANDATORY_NOT_COLLECTED, allowedDocumentKinds, checkDocumentFile, checkDocumentSet, detectDocumentType,
  requiredDocumentKinds, MAX_DOCUMENT_BYTES,
} from '../lib/documentRules';
import { crmDocumentsUrl, pushDocumentToCrm, signDocument, type FetchLike } from '../lib/crmClient';

const PDF = new Uint8Array(Buffer.from('%PDF-1.7\n'));
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 0, 0, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXE = new Uint8Array(Buffer.from('MZ\x90\x00\x03\x00\x00\x00'));

describe('which documents', () => {
  it('required: PAN, Aadhaar, bank statement, for both loan types and every occupation', () => {
    for (const loanType of ['secured', 'unsecured']) {
      for (const occupation of ['salaried', 'self-employed', 'business', 'retired']) {
        expect(requiredDocumentKinds({ loanType, occupation })).toEqual(['pan', 'aadhaar', 'bank_statement']);
      }
    }
  });
  it('the salary slip is offered to salaried applicants only, and is optional', () => {
    expect(allowedDocumentKinds({ occupation: 'salaried' })).toEqual(['pan', 'aadhaar', 'bank_statement', 'salary_slip']);
    expect(allowedDocumentKinds({ occupation: 'business' })).toEqual(['pan', 'aadhaar', 'bank_statement']);
    expect(requiredDocumentKinds({ occupation: 'salaried' })).not.toContain('salary_slip');
  });
  it('the CRM mandatory document LOS cannot collect is the bureau report', () => {
    expect(CRM_MANDATORY_NOT_COLLECTED).toEqual(['transunion_cibil']);
  });
  it('checkDocumentSet names each missing or not-allowed document', () => {
    expect(checkDocumentSet({ occupation: 'salaried' }, {})).toEqual({
      document_pan: 'PAN card is required', document_aadhaar: 'Aadhaar card is required', document_bank_statement: 'Bank statement is required',
    });
    expect(checkDocumentSet({ occupation: 'retired' }, { pan: 1, aadhaar: 1, bank_statement: 1, salary_slip: 1 })).toEqual({
      document_salary_slip: 'Salary slip is only for salaried applicants',
    });
    expect(checkDocumentSet({ occupation: 'salaried' }, { pan: 1, aadhaar: 1, bank_statement: 1, salary_slip: 1 })).toEqual({});
  });
});

describe('file checks (same as the CRM upload middleware)', () => {
  it('detects the real type from the first bytes', () => {
    expect(detectDocumentType(PDF)).toBe('application/pdf');
    expect(detectDocumentType(JPG)).toBe('image/jpeg');
    expect(detectDocumentType(PNG)).toBe('image/png');
    expect(detectDocumentType(EXE)).toBeNull();
    expect(detectDocumentType(new Uint8Array(Buffer.from('<html>')))).toBeNull();
    expect(detectDocumentType(new Uint8Array())).toBeNull();
  });
  it('accepts a real file whose name and type agree with its content', () => {
    expect(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: 10, head: PDF })).toBeNull();
    expect(checkDocumentFile({ name: 'a.JPEG', type: 'image/jpeg', size: 10, head: JPG })).toBeNull();
    expect(checkDocumentFile({ name: 'a.jpg', type: 'image/jpeg', size: 10, head: JPG })).toBeNull();
    expect(checkDocumentFile({ name: 'a.png', type: 'image/png', size: 10, head: PNG })).toBeNull();
  });
  it('refuses a renamed executable, a mismatched name or type, an empty file and one over 5 MB', () => {
    expect(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: 10, head: EXE })).toMatch(/Only PDF, JPG or PNG/);
    expect(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: 10, head: PNG })).toMatch(/does not match/);
    expect(checkDocumentFile({ name: 'a.png', type: 'application/pdf', size: 10, head: PDF })).toMatch(/does not match/);
    expect(checkDocumentFile({ name: 'a', type: 'application/pdf', size: 10, head: PDF })).toMatch(/does not match/);
    expect(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: 0, head: PDF })).toMatch(/empty/);
    expect(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: MAX_DOCUMENT_BYTES, head: PDF })).toBeNull();
    expect(checkDocumentFile({ name: 'a.pdf', type: 'application/pdf', size: MAX_DOCUMENT_BYTES + 1, head: PDF })).toMatch(/5 MB/);
  });
});

describe('crmClient: documents', () => {
  const config = { url: 'http://crm.local/leads/external-intake', apiKey: 'k'.repeat(32) };
  const doc = { externalId: '665f1c2e9b1e8a0012345678', orgUid: '0578570a-d049-4f4a-99b4-d1b3dea67e20', kind: 'pan', clientDocumentId: 'a:pan:b', filename: 'pan.pdf', contentType: 'application/pdf', bytes: PDF };
  const reply = (status: number, body: unknown, headers: Record<string, string> = {}): FetchLike =>
    async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

  it('builds the documents URL from the intake URL', () => {
    expect(crmDocumentsUrl('http://x/leads/external-intake/', 'a b')).toBe('http://x/leads/external-intake/a%20b/documents');
  });

  it('sends multipart with the key, and signs over the file hash when a secret is set', async () => {
    let seen: { url: string; init: RequestInit } | null = null;
    const fetchImpl: FetchLike = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ document: { id: 'd1' }, alreadyReceived: false }), { status: 201 }); };
    const secret = 's'.repeat(40);
    const r = await pushDocumentToCrm(doc, { ...config, hmacSecret: secret }, { fetchImpl, now: () => 1_764_150_000_000 });
    expect(r).toEqual({ ok: true, documentId: 'd1', alreadyReceived: false });
    expect(seen!.url).toBe(`${config.url}/${doc.externalId}/documents`);
    const headers = seen!.init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe(config.apiKey);
    expect(headers['x-timestamp']).toBe('1764150000');
    const fileSha = crypto.createHash('sha256').update(PDF).digest('hex');
    expect(headers['x-signature']).toBe(crypto.createHmac('sha256', secret).update(`1764150000.${doc.externalId}.pan.a:pan:b.${fileSha}.${doc.orgUid}`).digest('hex'));
    expect(signDocument(secret, '1764150000', { ...doc, sha256: fileSha })).toBe(headers['x-signature']);
    const form = seen!.init.body as FormData;
    expect(form.get('kind')).toBe('pan');
    expect(form.get('clientDocumentId')).toBe('a:pan:b');
    expect(form.get('orgUid')).toBe(doc.orgUid); // P6: sent and signed
    expect((form.get('file') as File).name).toBe('pan.pdf');
  });

  it('classifies the CRM\'s answers', async () => {
    expect(await pushDocumentToCrm(doc, config, { fetchImpl: reply(200, { document: { id: 'd' }, alreadyReceived: true }) })).toEqual({ ok: true, documentId: 'd', alreadyReceived: true });
    expect(await pushDocumentToCrm(doc, config, { fetchImpl: reply(409, { error: 'x', code: 'already_verified' }) })).toMatchObject({ ok: false, retryable: false, status: 409 });
    for (const s of [400, 413, 422]) expect(await pushDocumentToCrm(doc, config, { fetchImpl: reply(s, { error: 'no' }) })).toMatchObject({ ok: false, retryable: false, status: s });
    for (const s of [401, 403, 404, 500, 503]) expect(await pushDocumentToCrm(doc, config, { fetchImpl: reply(s, { error: 'no' }) })).toMatchObject({ ok: false, retryable: true, status: s });
    expect(await pushDocumentToCrm(doc, config, { fetchImpl: reply(429, {}, { 'retry-after': '90' }) })).toMatchObject({ ok: false, retryable: true, retryAfterSeconds: 90 });
    expect(await pushDocumentToCrm(doc, config, { fetchImpl: async () => { throw Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } }); } }))
      .toEqual({ ok: false, retryable: true, error: 'CRM unreachable (ECONNREFUSED)' });
    expect(await pushDocumentToCrm(doc, config, { fetchImpl: reply(201, {}) })).toMatchObject({ ok: false, retryable: true });
  });

  it('a CRM error message carrying personal data is scrubbed', async () => {
    const r = await pushDocumentToCrm(doc, config, { fetchImpl: reply(400, { error: 'bad file for asha@example.com ABCDE1234F' }) });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/asha@example|ABCDE1234F/);
  });
});
