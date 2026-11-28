/**
 * Reading a POST /api/applications request.
 *
 * The form sends multipart/form-data:
 *   application          the application, as a JSON string
 *   document.<kind>      one file per document (kind: pan | aadhaar | bank_statement | salary_slip)
 *
 * A plain JSON body is still read (it is how older callers send), but it has
 * no files, so it fails the document check unless the required documents
 * come too. The body is read with a hard size cap BEFORE it is parsed: four
 * 5 MB files plus the form, so nobody can make the server buffer more.
 */
import { DOCUMENT_KINDS, MAX_DOCUMENT_BYTES, type DocumentKind } from '@/lib/documentRules';

export const MAX_APPLICATION_JSON_BYTES = 1024 * 1024;
export const MAX_APPLICATION_REQUEST_BYTES = DOCUMENT_KINDS.length * MAX_DOCUMENT_BYTES + MAX_APPLICATION_JSON_BYTES + 64 * 1024;

export interface UploadedDocument {
  name: string;
  type: string;
  size: number;
  bytes: Uint8Array;
}

export type ParsedApplicationRequest =
  | { ok: true; data: unknown; files: Partial<Record<DocumentKind, UploadedDocument>> }
  | { ok: false; status: number; error: string };

class TooLarge extends Error {}

/** The whole body, or TooLarge as soon as it passes `max` bytes. */
async function readBodyLimited(request: Request, max: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) throw new TooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      // Stop reading. The rest of the body is never buffered.
      try { reader.releaseLock(); } catch { /* already released */ }
      throw new TooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out;
}

const tooLarge = (): ParsedApplicationRequest => ({
  ok: false, status: 413,
  error: `The application is too large: each document may be at most ${MAX_DOCUMENT_BYTES / (1024 * 1024)} MB.`,
});

export async function parseApplicationRequest(request: Request): Promise<ParsedApplicationRequest> {
  const contentType = request.headers.get('content-type') || '';

  if (!/^multipart\/form-data/i.test(contentType)) {
    try {
      const raw = await readBodyLimited(request, MAX_APPLICATION_JSON_BYTES);
      return { ok: true, data: JSON.parse(new TextDecoder().decode(raw)), files: {} };
    } catch (err) {
      if (err instanceof TooLarge) return tooLarge();
      return { ok: false, status: 400, error: 'The request body is not valid JSON.' };
    }
  }

  let form: FormData;
  try {
    const raw = await readBodyLimited(request, MAX_APPLICATION_REQUEST_BYTES);
    form = await new Response(raw as BodyInit, { headers: { 'content-type': contentType } }).formData();
  } catch (err) {
    if (err instanceof TooLarge) return tooLarge();
    return { ok: false, status: 400, error: 'The form could not be read.' };
  }

  const application = form.get('application');
  if (typeof application !== 'string') return { ok: false, status: 400, error: 'The "application" part is missing.' };
  if (application.length > MAX_APPLICATION_JSON_BYTES) return tooLarge();
  let data: unknown;
  try {
    data = JSON.parse(application);
  } catch {
    return { ok: false, status: 400, error: 'The "application" part is not valid JSON.' };
  }

  const files: Partial<Record<DocumentKind, UploadedDocument>> = {};
  for (const [key, value] of form.entries()) {
    if (key === 'application') continue;
    const kind = key.startsWith('document.') ? key.slice('document.'.length) : '';
    if (!(DOCUMENT_KINDS as readonly string[]).includes(kind) || typeof value === 'string') {
      return { ok: false, status: 400, error: `Unexpected form part "${key.slice(0, 40)}".` };
    }
    if (files[kind as DocumentKind]) return { ok: false, status: 400, error: `Only one file per document ("${kind}" was sent twice).` };
    const file = value as File;
    files[kind as DocumentKind] = {
      name: file.name || '',
      type: file.type || '',
      size: file.size,
      bytes: new Uint8Array(await file.arrayBuffer()),
    };
  }
  return { ok: true, data, files };
}
