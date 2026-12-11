/**
 * The LOS side of the Correm Console (multi-org P5, MULTI_ORG_PLAN.md 2.2).
 *
 * The Console is the registry of orgs. It tells LOS about an org with a signed
 * PUT and reads its usage with a signed GET
 * (app/api/internal/console/orgs/[id]/...):
 *  - PUT stores LOS's copy of the org (models/Org.ts): slug, name, status, apps,
 *    limits. Repeated PUTs are idempotent. Disabled, or LOS turned off: its
 *    apply link stops taking applications (lib/orgs.ts); nothing is deleted.
 *  - GET usage: the org's applications and the bytes of their stored documents.
 *
 * Signed like LMS and the CRM (Console src/lib/appClient.ts), with
 * CONSOLE_SECRET (the Console's CONSOLE_LOS_SECRET, at least 32 characters):
 *   x-console-timestamp: unix milliseconds (accepted within 5 minutes)
 *   x-console-signature: hex HMAC-SHA256 over "<ts>\n<METHOD>\n<path>\n<sha256 hex of the raw body>"
 */
import crypto from 'crypto';
import dbConnect from '@/lib/mongodb';
import Org from '@/models/Org';
import Application from '@/models/Application';
import { isOrgSlug } from '@/lib/orgs';
import { parseConsoleLogo, type OrgLogo } from '@/lib/orgLogo';

const SIGNATURE_WINDOW_MS = 5 * 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isOrgUid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

const consoleSecret = (): string | null => {
  const s = process.env.CONSOLE_SECRET;
  return s && s.length >= 32 ? s : null;
};

export function consoleSignature(secret: string, ts: string, method: string, path: string, body: string): string {
  const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
  return crypto.createHmac('sha256', secret).update(`${ts}\n${method.toUpperCase()}\n${path}\n${bodyHash}`).digest('hex');
}

export type SignatureCheck = { ok: true } | { ok: false; status: 401 | 503; message: string };

/** Checks the Console's signature on a request whose raw body is `body`. */
export function checkConsoleSignature(request: Request, body: string, now = Date.now()): SignatureCheck {
  const secret = consoleSecret();
  if (!secret) return { ok: false, status: 503, message: 'The Console link is not configured.' };
  const ts = request.headers.get('x-console-timestamp') || '';
  const sig = request.headers.get('x-console-signature') || '';
  const bad = { ok: false as const, status: 401 as const, message: 'Bad or stale signature.' };
  if (!/^\d{13}$/.test(ts) || Math.abs(now - Number(ts)) > SIGNATURE_WINDOW_MS) return bad;
  if (!/^[0-9a-f]{64}$/.test(sig)) return bad;
  const path = new URL(request.url).pathname;
  const want = Buffer.from(consoleSignature(secret, ts, request.method, path, body), 'hex');
  const got = Buffer.from(sig, 'hex');
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return bad;
  return { ok: true };
}

export interface ConsoleOrg {
  slug: string; name: string; status: 'active' | 'disabled';
  apps: { los: boolean; crm: boolean; lms: boolean }; limits: { filesBytes?: number; dbBytes?: number };
  /** P8 (optional: older Consoles do not send it). */
  storage: { blocked: boolean; filesUsedBytes?: number; filesLimitBytes?: number };
  /** The org's logo: undefined = not sent (older Console: keep the stored one), null = remove it. */
  logo?: OrgLogo | null;
}

export function parseConsoleOrg(body: unknown): { ok: true; org: ConsoleOrg } | { ok: false; message: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const apps = (b.apps && typeof b.apps === 'object' ? b.apps : null) as Record<string, unknown> | null;
  if (!isOrgSlug(b.slug)) return { ok: false, message: 'slug is invalid.' };
  if (name.length < 2 || name.length > 255) return { ok: false, message: 'name is invalid.' };
  if (b.status !== 'active' && b.status !== 'disabled') return { ok: false, message: 'status must be active or disabled.' };
  if (!apps || typeof apps.los !== 'boolean') return { ok: false, message: 'apps.los must be true or false.' };
  const limits = (b.limits && typeof b.limits === 'object' ? b.limits : {}) as Record<string, unknown>;
  const cleanLimits: ConsoleOrg['limits'] = {};
  for (const k of ['filesBytes', 'dbBytes'] as const) {
    const v = limits[k];
    if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) cleanLimits[k] = v;
  }
  const st = (b.storage && typeof b.storage === 'object' ? b.storage : {}) as Record<string, unknown>;
  const storage: ConsoleOrg['storage'] = { blocked: st.blocked === true };
  for (const k of ['filesUsedBytes', 'filesLimitBytes'] as const) {
    const v = st[k];
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) storage[k] = v;
  }
  const logo = parseConsoleLogo(b.logo);
  if (!logo.ok) return { ok: false, message: logo.message };
  return {
    ok: true,
    org: {
      slug: b.slug, name, status: b.status,
      apps: { los: apps.los, crm: apps.crm === true, lms: apps.lms === true },
      limits: cleanLimits,
      storage,
      ...(logo.logo !== undefined ? { logo: logo.logo } : {}),
    },
  };
}

export type UpsertResult =
  | { ok: true; outcome: 'created' | 'updated'; los: 'on' | 'off' }
  | { ok: false; status: 409; code: 'SLUG_TAKEN'; message: string };

/** Stores LOS's copy of the org. The slug of another org is refused. */
export async function upsertConsoleOrg(orgUid: string, org: ConsoleOrg): Promise<UpsertResult> {
  await dbConnect();
  const other = await Org.findOne({ slug: org.slug, _id: { $ne: orgUid } }).select('_id').lean();
  if (other) return { ok: false, status: 409, code: 'SLUG_TAKEN', message: 'Another org has this slug.' };
  const before = await Org.findById(orgUid).select('_id').lean();
  const set: Record<string, unknown> = { slug: org.slug, name: org.name, status: org.status, apps: org.apps, limits: org.limits, storage: org.storage };
  if (org.logo) set.logo = org.logo;
  await Org.updateOne(
    { _id: orgUid },
    org.logo === null ? { $set: set, $unset: { logo: 1 } } : { $set: set },
    { upsert: true, runValidators: true },
  );
  return { ok: true, outcome: before ? 'updated' : 'created', los: org.status === 'active' && org.apps.los ? 'on' : 'off' };
}

/** The org's applications, the bytes of their documents still stored in LOS, and (P8) the size of their records. */
export async function orgUsage(orgUid: string): Promise<{ applications: number; files_bytes: number; db_bytes: number }> {
  await dbConnect();
  const [applications, files, records] = await Promise.all([
    Application.countDocuments({ orgUid }),
    Application.aggregate<{ bytes: number }>([
      { $match: { orgUid } },
      { $unwind: '$documents' },
      { $match: { 'documents.fileDeletedAt': null } },
      { $group: { _id: null, bytes: { $sum: '$documents.size' } } },
    ]),
    Application.aggregate<{ bytes: number }>([
      { $match: { orgUid } },
      { $group: { _id: null, bytes: { $sum: { $bsonSize: '$$ROOT' } } } },
    ]),
  ]);
  return { applications, files_bytes: files[0]?.bytes ?? 0, db_bytes: records[0]?.bytes ?? 0 };
}
