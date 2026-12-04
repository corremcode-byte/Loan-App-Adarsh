/**
 * Sample applicant documents (real PDF / JPG / PNG headers) and a builder for
 * the multipart POST /api/applications request the form sends.
 */
import crypto from 'crypto';
import { withEmailToken } from './emailToken';

export const samplePdf = (label = 'doc') => Buffer.from(`%PDF-1.4\n% LOS test ${label} ${crypto.randomBytes(4).toString('hex')}\n%%EOF\n`);
export const samplePng = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(48)]);
export const sampleJpg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(48)]);
/** A Windows executable's header: what a renamed .exe looks like inside. */
export const sampleExe = () => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(62), Buffer.from('This program cannot be run in DOS mode.')]);

export interface TestFile { bytes: Buffer; name: string; type: string }

/** PAN, Aadhaar and bank statement: the documents every applicant must upload. */
export const requiredFiles = (): Record<string, TestFile> => ({
  pan: { bytes: samplePdf('pan'), name: 'my pan card.pdf', type: 'application/pdf' },
  aadhaar: { bytes: sampleJpg(), name: 'aadhaar.jpeg', type: 'image/jpeg' },
  bank_statement: { bytes: samplePdf('bank'), name: 'statement.pdf', type: 'application/pdf' },
});

/** The multipart request the apply form sends. `files: null` sends plain JSON instead (no documents). */
export function applicationRequest(body: unknown, files: Record<string, TestFile | undefined> | null = requiredFiles()): Request {
  if (files === null) {
    return new Request('http://localhost/api/applications', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(withEmailToken(body)),
    });
  }
  const form = new FormData();
  form.append('application', JSON.stringify(withEmailToken(body)));
  for (const [kind, f] of Object.entries(files)) {
    if (f) form.append(`document.${kind}`, new Blob([new Uint8Array(f.bytes)], { type: f.type }), f.name);
  }
  return new Request('http://localhost/api/applications', { method: 'POST', body: form });
}
