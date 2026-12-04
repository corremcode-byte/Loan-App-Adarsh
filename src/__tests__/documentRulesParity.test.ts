/**
 * Parity: LOS's document rules (lib/documentRules.ts) against the Lender CRM's
 * own code, so a file LOS accepts is never one the CRM refuses:
 *   - kind -> CRM document type: the CRM documents endpoint's KIND_TO_DOCUMENT_TYPE
 *   - required documents: the CRM's mandatory requirements for the checklist an
 *     LOS lead gets (business_loan + individual), from the CRM migrations
 *   - file checks: the CRM upload middleware itself (singleFileUpload.js), run
 *     on the same sample files
 *
 * Needs the CRM repo next to this one (or CRM_REPO_PATH); skipped otherwise.
 * The CRM's mandatory list can also be changed by a CRM admin at runtime; this
 * checks the shipped configuration.
 */
import fs from 'fs';
import path from 'path';
import {
  CRM_CHECKLIST_FOR_LOS, CRM_DOCUMENT_TYPE_BY_KIND, CRM_MANDATORY_NOT_COLLECTED, DOCUMENT_KINDS, MAX_DOCUMENT_BYTES,
  checkDocumentFile, requiredDocumentKinds,
} from '@/lib/documentRules';

const CRM_REPO = process.env.CRM_REPO_PATH || path.join(__dirname, '..', '..', '..', '..', 'crm-lender', 'CRM-lender');
const LEAD = path.join(CRM_REPO, 'backend', 'services', 'lead');
const CONTROLLER = path.join(LEAD, 'controllers', 'externalIntakeDocumentController.js');
const MIDDLEWARE = path.join(LEAD, 'middleware', 'singleFileUpload.js');
const MIGRATIONS = path.join(LEAD, 'config', 'migrations');
const available = [CONTROLLER, MIDDLEWARE, MIGRATIONS].every((p) => fs.existsSync(p));
const describeIfCrm = available ? describe : describe.skip;
if (!available) console.warn(`[documentRulesParity] skipped: CRM repo (with the documents endpoint) not found at ${CRM_REPO}`);

/** Every (loan_type, document_type, is_mandatory, applies_when) the CRM migrations seed. */
function seededRequirements() {
  const rows: Array<{ loanType: string; documentType: string; mandatory: boolean; appliesWhen: string }> = [];
  for (const f of fs.readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
    for (const block of sql.matchAll(/INSERT INTO document_requirements[\s\S]*?;/g)) {
      for (const m of block[0].matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*(true|false)\s*,\s*'([^']+)'\s*\)/g)) {
        rows.push({ loanType: m[1], documentType: m[2], mandatory: m[3] === 'true', appliesWhen: m[4] });
      }
    }
  }
  return rows;
}

describeIfCrm('document rules match the CRM', () => {
  it('kinds and the CRM document type each fills are the CRM endpoint\'s', () => {
    const src = fs.readFileSync(CONTROLLER, 'utf8');
    const block = /KIND_TO_DOCUMENT_TYPE = Object\.freeze\(\{([\s\S]*?)\}\)/.exec(src)![1];
    const crmMap = Object.fromEntries([...block.matchAll(/(\w+):\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
    expect(crmMap).toEqual(CRM_DOCUMENT_TYPE_BY_KIND);
    expect(Object.keys(crmMap)).toEqual([...DOCUMENT_KINDS]);
  });

  it('the checklist LOS assumes is the one the CRM gives an LOS lead', () => {
    const src = fs.readFileSync(CONTROLLER, 'utf8');
    expect(src).toMatch(new RegExp(`LOS_CLIENT_TYPE = '${CRM_CHECKLIST_FOR_LOS.clientType}'`));
    expect(src).toMatch(new RegExp(`\\|\\| '${CRM_CHECKLIST_FOR_LOS.loanType}'`));
  });

  it('LOS requires exactly the CRM\'s mandatory documents it can collect', () => {
    const forLosLead = seededRequirements().filter((r) => r.loanType === CRM_CHECKLIST_FOR_LOS.loanType
      && (r.appliesWhen === 'always' || r.appliesWhen === `entity_type=${CRM_CHECKLIST_FOR_LOS.clientType}`));
    const mandatory = forLosLead.filter((r) => r.mandatory).map((r) => r.documentType).sort();
    expect(mandatory).toEqual([...CRM_CHECKLIST_FOR_LOS.mandatory].sort());

    const collectable = new Set(Object.values(CRM_DOCUMENT_TYPE_BY_KIND));
    const requiredTypes = requiredDocumentKinds({ loanType: 'unsecured' }).map((k) => CRM_DOCUMENT_TYPE_BY_KIND[k]).sort();
    expect(requiredTypes).toEqual(mandatory.filter((t) => collectable.has(t)));
    expect(CRM_MANDATORY_NOT_COLLECTED).toEqual(mandatory.filter((t) => !collectable.has(t)));

    // Every kind LOS sends has a requirement on that checklist (else the CRM answers 422).
    for (const type of collectable) expect(forLosLead.map((r) => r.documentType)).toContain(type);
  });

  it('the file checks give the same answer as the CRM upload middleware', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const crm = require(MIDDLEWARE);
    expect(crm.MAX_UPLOAD_BYTES).toBe(MAX_DOCUMENT_BYTES);
    const pdf = Buffer.from('%PDF-1.4\n');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    const exe = Buffer.from('MZ\x90\x00\x03\x00\x00\x00');
    const cases: Array<[Buffer, string, string]> = [
      [pdf, 'a.pdf', 'application/pdf'], [png, 'a.png', 'image/png'], [jpg, 'a.jpg', 'image/jpeg'], [jpg, 'a.jpeg', 'image/jpeg'],
      [exe, 'a.pdf', 'application/pdf'], [png, 'a.pdf', 'application/pdf'], [pdf, 'a.png', 'image/png'], [pdf, 'a.pdf', 'image/png'],
      [jpg, 'a.png', 'image/jpeg'], [Buffer.from('<html>'), 'a.png', 'image/png'], [Buffer.alloc(0), 'a.pdf', 'application/pdf'],
    ];
    for (const [buffer, name, type] of cases) {
      const los = checkDocumentFile({ name, type, size: buffer.length, head: new Uint8Array(buffer) }) === null;
      const crmOk = crm.checkFileContent({ buffer, size: buffer.length, originalname: name, mimetype: type }) === null;
      expect({ name, type, head: buffer.subarray(0, 4).toString('hex'), los }).toEqual({ name, type, head: buffer.subarray(0, 4).toString('hex'), los: crmOk });
    }
  });
});
