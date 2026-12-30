/**
 * Applicant documents, end to end inside LOS: the real POST /api/applications
 * (multipart), GridFS on a throwaway in-memory MongoDB (never .env.local's
 * database), the after-response push and the cron, against a local fake CRM
 * that follows EXTERNAL_INTAKE.md section 10.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { startMemoryMongo, stopMemoryMongo } from './helpers/memoryMongo';
import { startFakeCrm, type FakeCrm } from './helpers/fakeCrm';
import {
  applicationRequest, requiredFiles, samplePdf, samplePng, sampleExe, type TestFile,
} from './helpers/documents';

jest.setTimeout(180_000);

const mockAfterTasks: Array<() => Promise<unknown>> = [];
jest.mock('@/lib/afterResponse', () => ({
  runAfterResponse: jest.fn((_name: string, task: () => Promise<unknown>) => { mockAfterTasks.push(task); }),
}));

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
let postApplication: Handler;
let postRetry: Handler;
let getStatus: Handler;
let postSync: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Application: any;
let store: typeof import('../lib/documentStore');
let crm: FakeCrm;
const CRON_SECRET = crypto.randomBytes(24).toString('hex');

const runAfterTasks = async () => { while (mockAfterTasks.length) await mockAfterTasks.shift()!(); };
const cron = () => postRetry(new Request('http://localhost/api/integrations/crm/retry', { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } }));
const status = async () => (await getStatus(new Request('http://localhost/api/integrations/crm/status', { headers: { 'x-cron-secret': CRON_SECRET } }))).json();
const syncOne = (id: string) => postSync(
  new Request(`http://localhost/api/applications/${id}/crm-sync`, { method: 'POST', headers: { 'x-cron-secret': CRON_SECRET } }),
  { params: Promise.resolve({ id }) }
);
const load = (id: string) => Application.findById(id).lean();
const makeDue = () => Application.updateMany({}, { $set: { crmNextAttemptAt: new Date(Date.now() - 1000), 'documents.$[].crmNextAttemptAt': new Date(Date.now() - 1000) } });
const docRequests = () => crm.requests.filter((r) => r.path.endsWith('/documents'));
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

const form = (overrides: Record<string, unknown> = {}) => ({
  phoneNumber: `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`,
  loanType: 'unsecured',
  firstName: 'Asha', middleName: '', lastName: 'Rao',
  gender: 'female', dateOfBirth: '1990-04-15', maritalStatus: 'married', email: 'asha.rao@example.com',
  address: { street: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
  panNumber: 'ABCDE1234F', aadhaarNumber: '234567890123',
  occupation: 'salaried', employerName: 'Infosys Ltd', monthlyIncome: 90000, yearsOfExperience: 8,
  hasExistingLoans: 'no', existingLoans: [],
  loanAmount: 300000, loanPurpose: 'home-renovation', preferredTenure: 36, interestRate: 12,
  expectedEMI: 0, cibilScore: 760,
  ...overrides,
});
const submit = async (overrides: Record<string, unknown> = {}, files: Record<string, TestFile | undefined> | null = requiredFiles()) => {
  const res = await postApplication(applicationRequest(form(overrides), files));
  const body = await res.json();
  return { res, body, id: body.application?._id ? String(body.application._id) : undefined };
};
const gridFsCount = async () => {
  const mongoose = (await import('mongoose')).default;
  return mongoose.connection.db!.collection('applicationDocuments.files').countDocuments();
};

beforeAll(async () => {
  await startMemoryMongo();
  crm = await startFakeCrm();
  Object.assign(process.env, {
    CRM_INTAKE_URL: crm.url, CRM_INTAKE_API_KEY: crm.apiKey, CRM_RETRY_CRON_SECRET: CRON_SECRET, ALLOW_REMOTE_DB: 'false',
  });
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  delete process.env.LOS_KEEP_DOCS_AFTER_SYNC;
  ({ POST: postApplication } = await import('../app/api/applications/route'));
  ({ POST: postRetry } = await import('../app/api/integrations/crm/retry/route'));
  ({ GET: getStatus } = await import('../app/api/integrations/crm/status/route'));
  ({ POST: postSync } = await import('../app/api/applications/[id]/crm-sync/route'));
  Application = (await import('../models/Application')).default;
  store = await import('../lib/documentStore');
  await (await import('../lib/mongodb')).default();
});

beforeEach(async () => {
  crm.mode = 'up';
  crm.documentsMode = 'up';
  crm.hmacSecret = null;
  delete process.env.CRM_INTAKE_HMAC_SECRET;
  delete process.env.LOS_KEEP_DOCS_AFTER_SYNC;
  crm.leads.clear();
  crm.documents.clear();
  crm.requests.length = 0;
  mockAfterTasks.length = 0;
  await Application.deleteMany({});
  const mongoose = (await import('mongoose')).default;
  await mongoose.connection.db!.collection('applicationDocuments.files').deleteMany({});
  await mongoose.connection.db!.collection('applicationDocuments.chunks').deleteMany({});
});

afterAll(async () => {
  await crm?.close();
  await stopMemoryMongo();
});

describe('upload validation (server, same rules as the form and the CRM)', () => {
  it('PAN, Aadhaar and bank statement are required, for secured and unsecured alike', async () => {
    for (const loanType of ['secured', 'unsecured']) {
      const extra = loanType === 'secured'
        ? { collateral: { propertyType: 'residential', estimatedValue: 4500000, ownershipStatus: 'self-owned', propertyAddress: '12 MG Road, Pune' } }
        : {};
      const { res, body } = await submit({ loanType, ...extra }, {});
      expect(res.status).toBe(400);
      expect(Object.keys(body.errors).sort()).toEqual(['document_aadhaar', 'document_bank_statement', 'document_pan']);
      const { res: one } = await submit({ loanType, ...extra }, { ...requiredFiles(), bank_statement: undefined });
      expect(one.status).toBe(400);
    }
    expect(await Application.countDocuments()).toBe(0);
    expect(await gridFsCount()).toBe(0);
  });

  it('a plain JSON submission (no files) is refused for missing documents', async () => {
    const { res, body } = await submit({}, null);
    expect(res.status).toBe(400);
    expect(body.errors.document_pan).toBe('PAN card is required');
  });

  it('an .exe renamed to .pdf is refused by its real bytes', async () => {
    const { res, body } = await submit({}, { ...requiredFiles(), pan: { bytes: sampleExe(), name: 'pan.pdf', type: 'application/pdf' } });
    expect(res.status).toBe(400);
    expect(body.errors).toEqual({ document_pan: 'Only PDF, JPG or PNG files are accepted.' });
    expect(await gridFsCount()).toBe(0);
  });

  it('a real file whose name or type is a different format is refused', async () => {
    const png = await submit({}, { ...requiredFiles(), pan: { bytes: samplePng(), name: 'pan.pdf', type: 'application/pdf' } });
    expect(png.res.status).toBe(400);
    expect(png.body.errors.document_pan).toMatch(/does not match its name or type/);
    const wrongType = await submit({}, { ...requiredFiles(), pan: { bytes: samplePdf(), name: 'pan.pdf', type: 'image/png' } });
    expect(wrongType.res.status).toBe(400);
  });

  it('over 5 MB is refused; exactly 5 MB is accepted', async () => {
    const head = Buffer.from('%PDF-1.4\n');
    const exact = Buffer.concat([head, Buffer.alloc(5 * 1024 * 1024 - head.length)]);
    const over = await submit({}, { ...requiredFiles(), bank_statement: { bytes: Buffer.concat([exact, Buffer.from('x')]), name: 'b.pdf', type: 'application/pdf' } });
    expect(over.res.status).toBe(400);
    expect(over.body.errors.document_bank_statement).toMatch(/maximum is 5 MB/);
    const ok = await submit({}, { ...requiredFiles(), bank_statement: { bytes: exact, name: 'b.pdf', type: 'application/pdf' } });
    expect(ok.res.status).toBe(200);
  });

  it('a request bigger than four 5 MB files plus the form is cut off with 413 before it is parsed', async () => {
    const huge = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(22 * 1024 * 1024)]);
    const { res } = await submit({}, { ...requiredFiles(), bank_statement: { bytes: huge, name: 'b.pdf', type: 'application/pdf' } });
    expect(res.status).toBe(413);
  });

  it('a salary slip is optional for salaried applicants, and refused for anyone else', async () => {
    const salaried = await submit({ occupation: 'salaried' }, { ...requiredFiles(), salary_slip: { bytes: samplePdf('slip'), name: 'slip.pdf', type: 'application/pdf' } });
    expect(salaried.res.status).toBe(200);
    expect((await load(salaried.id!)).documents.map((d: { kind: string }) => d.kind).sort()).toEqual(['aadhaar', 'bank_statement', 'pan', 'salary_slip']);

    const business = await submit(
      { occupation: 'business', employerName: 'Rao Traders', gstinNumber: '27AAPFU0939F1ZV' },
      { ...requiredFiles(), salary_slip: { bytes: samplePdf('slip'), name: 'slip.pdf', type: 'application/pdf' } }
    );
    expect(business.res.status).toBe(400);
    expect(business.body.errors.document_salary_slip).toMatch(/only for salaried/);
  });

  it('unknown or repeated file parts are refused', async () => {
    const odd = new FormData();
    odd.append('application', JSON.stringify(form()));
    odd.append('document.passport', new Blob([samplePdf()], { type: 'application/pdf' }), 'p.pdf');
    expect((await postApplication(new Request('http://localhost/api/applications', { method: 'POST', body: odd }))).status).toBe(400);

    const twice = new FormData();
    twice.append('application', JSON.stringify(form()));
    for (const [k, f] of Object.entries(requiredFiles())) twice.append(`document.${k}`, new Blob([new Uint8Array(f.bytes)], { type: f.type }), f.name);
    twice.append('document.pan', new Blob([samplePdf()], { type: 'application/pdf' }), 'again.pdf');
    expect((await postApplication(new Request('http://localhost/api/applications', { method: 'POST', body: twice }))).status).toBe(400);
  });

  it('a field error is still reported first, and nothing is stored', async () => {
    const { res, body } = await submit({ email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(body.error).toBe('Invalid email format');
    expect(await gridFsCount()).toBe(0);
  });

  it('a submitted "documents" list in the JSON is ignored: only uploaded files count', async () => {
    const fake = [{ kind: 'pan', clientDocumentId: 'x', fileId: '665f1c2e9b1e8a0012345678', crmSyncStatus: 'sent' }];
    const { res, id } = await submit({ documents: fake });
    expect(res.status).toBe(200);
    const app = await load(id!);
    expect(app.documents).toHaveLength(3);
    expect(app.documents.every((d: { crmSyncStatus: string }) => d.crmSyncStatus === 'pending')).toBe(true);
  });
});

describe('GridFS save', () => {
  it('each file is stored in GridFS, linked to the application, with its own pending sync state', async () => {
    const files = requiredFiles();
    const { res, body, id } = await submit({}, files);
    expect(res.status).toBe(200);
    // The response never carries storage details.
    expect(body.application.documents).toEqual([{ kind: 'pan' }, { kind: 'aadhaar' }, { kind: 'bank_statement' }]);

    const app = await load(id!);
    expect(app.documents).toHaveLength(3);
    for (const d of app.documents) {
      const sent = files[d.kind];
      expect(d).toMatchObject({ crmSyncStatus: 'pending', crmSyncAttempts: 0, crmRetryable: true, crmDocumentId: null, fileDeletedAt: null });
      expect(d.clientDocumentId).toBe(`${id}:${d.kind}:${d._id}`);
      expect(d.size).toBe(sent.bytes.length);
      expect(d.sha256).toBe(sha(sent.bytes));
      expect(d.contentType).toBe(sent.type);
      // Stored under `<kind><ext>`, never the applicant's own file name ("my pan card.pdf").
      expect(d.filename).toBe(d.kind === 'aadhaar' ? 'aadhaar.jpg' : `${d.kind}.pdf`);
      const bytes = await store.readDocumentForCrmPush(d.fileId);
      expect(bytes!.equals(sent.bytes)).toBe(true);
    }
    const mongoose = (await import('mongoose')).default;
    const meta = await mongoose.connection.db!.collection('applicationDocuments.files').find({}).toArray();
    expect(meta).toHaveLength(3);
    for (const m of meta) {
      expect(m.metadata.applicationId).toBe(id);
      expect(JSON.stringify(m)).not.toMatch(/Asha|Rao|ABCDE1234F|my pan card/);
    }
  });

  it('if saving the application fails, the files already stored are removed again', async () => {
    const spy = jest.spyOn(Application, 'create').mockRejectedValueOnce(new Error('disk full'));
    const { res } = await submit();
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await gridFsCount()).toBe(0);
  });
});

describe('push: the lead first, then each document', () => {
  it('after the response: the lead, then the three documents; each lands as one document in the CRM, and LOS deletes its copy', async () => {
    const files = requiredFiles();
    const { id } = await submit({}, files);
    expect(crm.requests).toHaveLength(0);
    await runAfterTasks();

    expect(crm.requests.map((r) => r.path)).toEqual([
      '/leads/external-intake',
      `/leads/external-intake/${id}/documents`, `/leads/external-intake/${id}/documents`, `/leads/external-intake/${id}/documents`,
    ]);
    const inCrm = crm.documents.get(id!)!;
    expect(inCrm.map((d) => d.kind).sort()).toEqual(['aadhaar', 'bank_statement', 'pan']);
    for (const d of inCrm) {
      expect(d.sha256).toBe(sha(files[d.kind].bytes));
      expect(d.filename).not.toMatch(/my pan card/);
    }

    const app = await load(id!);
    expect(app.crmSyncStatus).toBe('sent');
    for (const d of app.documents) {
      expect(d.crmSyncStatus).toBe('sent');
      expect(d.crmDocumentId).toBe(inCrm.find((c) => c.clientDocumentId === d.clientDocumentId)!.id);
      expect(d.fileDeletedAt).toBeTruthy();
      expect(await store.documentExists(d.fileId)).toBe(false);
    }
    expect(await gridFsCount()).toBe(0);
  });

  it('LOS_KEEP_DOCS_AFTER_SYNC=true keeps LOS\'s copy after the CRM confirms', async () => {
    process.env.LOS_KEEP_DOCS_AFTER_SYNC = 'true';
    const { id } = await submit();
    await runAfterTasks();
    const app = await load(id!);
    expect(app.documents.every((d: { crmSyncStatus: string; fileDeletedAt: unknown }) => d.crmSyncStatus === 'sent' && d.fileDeletedAt === null)).toBe(true);
    expect(await gridFsCount()).toBe(3);
    expect((await status()).documents).toMatchObject({ storedInLos: 3, keptAfterSync: true });
  });

  it('signing on: document uploads are signed over the file\'s hash, and the CRM accepts them', async () => {
    const secret = crypto.randomBytes(32).toString('hex');
    crm.hmacSecret = secret;
    process.env.CRM_INTAKE_HMAC_SECRET = secret;
    const { id } = await submit();
    await runAfterTasks();
    expect(docRequests()).toHaveLength(3);
    expect(docRequests().every((r) => /^[0-9a-f]{64}$/.test(String(r.headers['x-signature'])))).toBe(true);
    expect(crm.documents.get(id!)).toHaveLength(3);
  });

  it('CRM down for documents: the lead stays sent, the documents are failed and retried later by the cron', async () => {
    crm.documentsMode = 'down';
    const { id } = await submit();
    await runAfterTasks();
    let app = await load(id!);
    expect(app).toMatchObject({ crmSyncStatus: 'sent', crmLastError: '', crmSyncAttempts: 0 });
    for (const d of app.documents) {
      expect(d).toMatchObject({ crmSyncStatus: 'failed', crmSyncAttempts: 1, crmRetryable: true, crmLastError: 'CRM error (HTTP 503)' });
      expect(d.crmNextAttemptAt).toBeTruthy();
      expect(await store.documentExists(d.fileId)).toBe(true); // kept until the CRM has it
    }

    // Not due yet: the cron leaves them alone.
    expect((await (await cron()).json()).documents).toMatchObject({ applications: 0, sent: 0 });

    crm.documentsMode = 'up';
    await makeDue();
    const run = await (await cron()).json();
    expect(run.documents).toMatchObject({ applications: 1, sent: 3, failed: 0 });
    app = await load(id!);
    expect(app.documents.every((d: { crmSyncStatus: string }) => d.crmSyncStatus === 'sent')).toBe(true);
    expect(crm.documents.get(id!)).toHaveLength(3);
    expect(await gridFsCount()).toBe(0);
  });

  it('the whole CRM down: documents wait for their lead; one cron run later sends the lead, then its documents', async () => {
    crm.mode = 'down';
    const { id } = await submit();
    await runAfterTasks();
    let app = await load(id!);
    expect(app.crmSyncStatus).toBe('failed');
    expect(app.documents.every((d: { crmSyncStatus: string; crmSyncAttempts: number }) => d.crmSyncStatus === 'pending' && d.crmSyncAttempts === 0)).toBe(true);
    expect(docRequests()).toHaveLength(0);
    expect((await status()).documents).toMatchObject({ counts: { pending: 3, sent: 0, failed: 0 }, waitingForLead: 3 });

    crm.mode = 'up';
    await makeDue();
    const run = await (await cron()).json();
    expect(run).toMatchObject({ sent: 1, documents: { sent: 3 } });
    app = await load(id!);
    expect(app.crmSyncStatus).toBe('sent');
    expect(crm.documents.get(id!)).toHaveLength(3);
    // The lead's push came first.
    expect(crm.requests.findIndex((r) => r.path.endsWith('/documents'))).toBeGreaterThan(crm.requests.findLastIndex((r) => r.path === '/leads/external-intake'));
  });

  it('a document failure never marks the lead push as failed', async () => {
    crm.documentsMode = 'reject';
    const { id } = await submit();
    await runAfterTasks();
    const app = await load(id!);
    expect(app).toMatchObject({ crmSyncStatus: 'sent', crmRetryable: true, crmLastError: '' });
    expect(app.documents[0]).toMatchObject({ crmSyncStatus: 'failed', crmRetryable: false, crmNextAttemptAt: null });
    expect(app.documents[0].crmLastError).toMatch(/^CRM refused the document \(HTTP 400\)/);
  });

  it('a document already verified in the CRM (409) is not retried and LOS keeps its copy', async () => {
    crm.documentsMode = 'verified';
    const { id } = await submit();
    await runAfterTasks();
    const app = await load(id!);
    for (const d of app.documents) {
      expect(d).toMatchObject({ crmSyncStatus: 'failed', crmRetryable: false, crmNextAttemptAt: null, fileDeletedAt: null });
      expect(d.crmLastError).toMatch(/HTTP 409/);
    }
    await makeDue();
    expect((await (await cron()).json()).documents.applications).toBe(0);
  });

  it('pushed twice (a lost reply, a forced resync): still exactly one document per kind in the CRM', async () => {
    process.env.LOS_KEEP_DOCS_AFTER_SYNC = 'true';
    const { id } = await submit();
    await runAfterTasks();
    expect(crm.documents.get(id!)).toHaveLength(3);

    // LOS lost the CRM's answers: it thinks nothing was sent.
    await Application.updateOne({ _id: id }, { $set: { 'documents.$[].crmSyncStatus': 'pending', 'documents.$[].crmDocumentId': null } });
    const res = await (await syncOne(id!)).json();
    expect(res.documentsResult.documents.map((d: { outcome: string; alreadyReceived: boolean }) => [d.outcome, d.alreadyReceived]))
      .toEqual([['sent', true], ['sent', true], ['sent', true]]);
    expect(crm.documents.get(id!)).toHaveLength(3);
    expect(res.crm.documents.every((d: { crmSyncStatus: string }) => d.crmSyncStatus === 'sent')).toBe(true);
  });

  it('two pushes at the same moment: each document goes once (the lease), and the CRM holds one copy', async () => {
    const { id } = await submit();
    mockAfterTasks.length = 0;
    const { syncApplication } = await import('../lib/crmSync');
    const { syncApplicationDocuments } = await import('../lib/crmDocumentSync');
    await syncApplication(id!);
    await Promise.all([syncApplicationDocuments(id!), syncApplicationDocuments(id!), syncApplicationDocuments(id!)]);
    expect(docRequests()).toHaveLength(3);
    expect(crm.documents.get(id!)).toHaveLength(3);
  });

  it('a file that is no longer stored is failed for good, not retried', async () => {
    process.env.LOS_KEEP_DOCS_AFTER_SYNC = 'true';
    crm.mode = 'down';
    const { id } = await submit();
    await runAfterTasks();
    const app = await load(id!);
    await store.deleteDocument(app.documents[0].fileId);
    crm.mode = 'up';
    await makeDue();
    await cron();
    const after = await load(id!);
    expect(after.documents[0]).toMatchObject({ crmSyncStatus: 'failed', crmRetryable: false, crmLastError: 'The file is no longer stored in LOS' });
    expect(after.documents.slice(1).every((d: { crmSyncStatus: string }) => d.crmSyncStatus === 'sent')).toBe(true);
  });
});

describe('status route: document counts and failed ids, no personal data', () => {
  it('counts documents by sync status and lists failed ones by id and kind only', async () => {
    const ok = await submit();
    await runAfterTasks();
    crm.documentsMode = 'down';
    const bad = await submit({ firstName: 'Zubin', panNumber: 'ZZZZZ9999Z' });
    await runAfterTasks();

    const s = await status();
    expect(s.documents.counts).toEqual({ pending: 0, sent: 3, failed: 3 });
    expect(s.documents.waitingForLead).toBe(0);
    expect(s.documents.storedInLos).toBe(3);
    expect(s.documents.failed).toHaveLength(3);
    for (const f of s.documents.failed) {
      expect(Object.keys(f).sort()).toEqual(['applicationId', 'attempts', 'autoRetry', 'documentId', 'error', 'kind', 'nextAttemptAt']);
      expect(f.applicationId).toBe(bad.id);
      expect(f).toMatchObject({ attempts: 1, autoRetry: true, error: 'CRM error (HTTP 503)' });
    }
    expect(JSON.stringify(s)).not.toMatch(/Zubin|Asha|ZZZZZ9999Z|ABCDE1234F|234567890123|example\.com|\.pdf|sha256/);
    expect(ok.id).toBeTruthy();
  });

  it('needs the secret', async () => {
    const res = await getStatus(new Request('http://localhost/api/integrations/crm/status'));
    expect(res.status).toBe(401);
  });
});

describe('no route lets anyone download a stored file', () => {
  const appDir = path.join(__dirname, '..', 'app');
  const routeFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? routeFiles(p) : /^(route|page)\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });

  it('no page or route reads from GridFS; the only file reader is used by the CRM push alone', () => {
    for (const file of routeFiles(appDir)) {
      const src = fs.readFileSync(file, 'utf8');
      expect({ file, hits: src.match(/readDocumentForCrmPush|openDownloadStream|GridFSBucket|applicationDocuments\b/g) }).toEqual({ file, hits: null });
    }
    const libDir = path.join(__dirname, '..', 'lib');
    const libFiles = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? libFiles(path.join(dir, e.name)) : [path.relative(libDir, path.join(dir, e.name)).split(path.sep).join('/')]);
    const readers = libFiles(libDir).filter((f) => /readDocumentForCrmPush/.test(fs.readFileSync(path.join(libDir, f), 'utf8')));
    expect(readers.sort()).toEqual(['crmDocumentSync.ts', 'documentStore.ts']);
    // Raw GridFS reads: the document store, and the suite's signed org export (a backup for the suite only).
    const gridReaders = libFiles(libDir).filter((f) => /openDownloadStream/.test(fs.readFileSync(path.join(libDir, f), 'utf8')));
    expect(gridReaders.sort()).toEqual(['documentStore.ts', 'suite/orgdata.ts']);
  });

  it('the API routes are exactly the known set (none serves files)', () => {
    const api = routeFiles(path.join(appDir, 'api')).map((f) => path.relative(appDir, f).split(path.sep).join('/')).sort();
    expect(api).toEqual([
      'api/applications/[id]/crm-sync/route.ts',
      'api/applications/route.ts',
      'api/eligibility/route.ts',
      'api/health/route.ts',
      'api/integrations/crm/retry/route.ts',
      'api/integrations/crm/status/route.ts',
      'api/internal/console/orgs/[id]/route.ts',
      'api/internal/console/orgs/[id]/usage/route.ts',
      // The org's public logo (from the Console): org branding only, never an applicant's file (checked below).
      'api/org-logo/[slug]/route.ts',
      'api/otp/email/send/route.ts',
      'api/otp/email/verify/route.ts',
      // Suite mode (src/lib/suite/): staff sign-in, org settings, the org's own logo, and the suite's signed calls. The
      // org export carries documents to the suite's backup only; it answers 401 without the suite's signature (below).
      'api/public/suite/events/route.ts',
      'api/public/suite/orgs/[org]/[action]/route.ts',
      'api/suite/apps/route.ts',
      'api/suite/org/logo/route.ts',
      'api/suite/org/route.ts',
    ].concat(['api/auth/logout/route.ts', 'api/auth/sso/callback/route.ts', 'api/auth/sso/start/route.ts', 'api/auth/status/route.ts']).sort());
  });

  it('the suite org export route is signed-only (the suite signature is checked before anything is read)', () => {
    const src = fs.readFileSync(path.join(appDir, 'api', 'public', 'suite', 'orgs', '[org]', '[action]', 'route.ts'), 'utf8');
    expect(src.indexOf('requireSuiteSignature(request)')).toBeGreaterThan(-1);
    expect(src.indexOf('requireSuiteSignature(request)')).toBeLessThan(src.indexOf('exportOrg('));
  });

  it('the org logo route reads only the org record (no application, no document store)', () => {
    const src = fs.readFileSync(path.join(appDir, 'api', 'org-logo', '[slug]', 'route.ts'), 'utf8');
    const imports = Array.from(src.matchAll(/from '([^']+)'/g), (m) => m[1]).sort();
    expect(imports).toEqual(['@/lib/mongodb', '@/lib/orgs', '@/models/Org']);
    expect(src).not.toMatch(/Application|documentStore|GridFS|documents/);
  });

  it('the routes that do exist return no file content', async () => {
    const { id } = await submit();
    await runAfterTasks();
    const s = JSON.stringify(await status());
    expect(s).not.toMatch(/%PDF|fileId|chunks/);
    const sync = JSON.stringify(await (await syncOne(id!)).json());
    expect(sync).not.toMatch(/%PDF|fileId|"sha256"/);
    const { GET } = await import('../app/api/applications/route');
    expect((await GET()).status).toBe(404);
  });
});
