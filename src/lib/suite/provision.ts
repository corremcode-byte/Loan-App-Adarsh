/**
 * Suite org -> LOS org (models/Org.ts, field suiteOrgId; one each way).
 *
 *  - linked: that org. Deleted by the suite's permanent delete (suiteDeletedAt) -> refused, 410.
 *  - not linked: a new LOS org (uuid _id like the Console's), named after the suite org, with a free slug, LOS on and
 *    the public link OFF (status "disabled") until the org admin turns it on in LOS settings. Existing LOS orgs
 *    (from the Console) are linked BEFORE suite mode goes live by scripts/suite/map_suite_orgs.mjs --apply.
 *
 * Staff are not stored in LOS: the session carries who they are (lib/suite/sessions.ts).
 */
import crypto from 'crypto';
import dbConnect from '@/lib/mongodb';
import Org, { type IOrg } from '@/models/Org';
import { homeOrgSlug } from '@/lib/homeOrg';
import { isOrgSlug } from '@/lib/orgs';

export class Refused extends Error {
  constructor(message: string, readonly status = 403) {
    super(message);
  }
}

/** Paths that are LOS pages, never an org's slug. */
export const RESERVED_SLUGS = new Set(['api', 'apply', 'emi-calculator', 'thank-you', 'staff', 'admin', 'login', 'logout', 'settings', 'suite', '_next']);

export function slugCandidates(name: string, suiteOrgId: number): string[] {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 30).replace(/-+$/, '');
  return [base, `${base}-${suiteOrgId}`, `org-${suiteOrgId}`].filter((s) => isOrgSlug(s));
}

export const slugAllowed = (slug: string): boolean => isOrgSlug(slug) && !RESERVED_SLUGS.has(slug) && slug !== homeOrgSlug();

export async function linkedOrg(suiteOrgId: number): Promise<Pick<IOrg, '_id' | 'slug' | 'name' | 'status' | 'apps' | 'suiteDeletedAt' | 'orgSuspended'> | null> {
  await dbConnect();
  return Org.findOne({ suiteOrgId }, { _id: 1, slug: 1, name: 1, status: 1, apps: 1, suiteDeletedAt: 1, orgSuspended: 1 }).lean();
}

/** The LOS org of a suite org, created on first use. Returns its orgUid. */
export async function ensureOrg(suiteOrgId: number, suiteOrgName: string): Promise<string> {
  const found = await linkedOrg(suiteOrgId);
  if (found) {
    if (found.suiteDeletedAt) throw new Refused("This organisation's LOS data has been deleted.", 410);
    if (found.orgSuspended) throw new Refused('This organisation is suspended in the Correm Suite.', 403);
    // The suite owns the org's name: follow a rename on every sign-in (and tenant event that carries it).
    const name = (suiteOrgName || '').trim().slice(0, 255);
    if (name.length >= 2 && name !== found.name) await Org.updateOne({ _id: found._id }, { $set: { name } });
    return found._id;
  }
  const name = (suiteOrgName || `Organisation ${suiteOrgId}`).trim().slice(0, 255);
  for (const slug of slugCandidates(name, suiteOrgId)) {
    if (!slugAllowed(slug)) continue;
    if (await Org.exists({ slug })) continue;
    try {
      const _id = crypto.randomUUID();
      await Org.create({
        _id, slug, name: name.length >= 2 ? name : `Organisation ${suiteOrgId}`, status: 'disabled',
        apps: { los: true, crm: false, lms: false }, limits: {}, storage: { blocked: false }, suiteOrgId,
      });
      return _id;
    } catch (e) {
      // A second sign-in of the same org at the same moment: the unique suiteOrgId index lets only one win.
      const again = await linkedOrg(suiteOrgId);
      if (again) return again._id;
      if ((e as { code?: number }).code !== 11000) throw e;
    }
  }
  throw new Refused('LOS could not set up this organisation (no free link name). Ask the Correm team.', 409);
}

/** org.suspended / org.resumed: the whole org stopped or served again by a suite operator. */
export async function setOrgSuspended(suiteOrgId: number, suspended: boolean): Promise<boolean> {
  await dbConnect();
  const r = await Org.updateOne({ suiteOrgId, suiteDeletedAt: { $exists: false } }, suspended ? { $set: { orgSuspended: true } } : { $unset: { orgSuspended: 1 } });
  return r.matchedCount > 0;
}

/** org.renamed: the suite owns the name. */
export async function renameOrg(suiteOrgId: number, name: string): Promise<boolean> {
  const n = (name || '').trim().slice(0, 255);
  if (n.length < 2) return false;
  await dbConnect();
  return (await Org.updateOne({ suiteOrgId, suiteDeletedAt: { $exists: false } }, { $set: { name: n } })).matchedCount > 0;
}

/** Tenant events: LOS on/off for the org (off = its public link shows "not active"; nothing is deleted). */
export async function setLosOn(suiteOrgId: number, on: boolean): Promise<boolean> {
  await dbConnect();
  const r = await Org.updateOne({ suiteOrgId, suiteDeletedAt: { $exists: false } }, { $set: { 'apps.los': on } });
  return r.matchedCount > 0;
}
