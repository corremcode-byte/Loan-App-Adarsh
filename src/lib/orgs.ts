/**
 * Multi-org (P5): which org an apply link belongs to, and whether it may take
 * applications.
 *
 * - /<slug>/apply is the org's link; /apply (no slug) is DEFAULT_ORG_SLUG's
 *   (default "correm").
 * - The org comes from the copy the Console keeps in LOS (models/Org.ts).
 *   Correm has a built-in record for as long as the Console has not sent one,
 *   so LOS works as before without the Console.
 * - An org takes applications only while it is active and has LOS turned on.
 *   Disabled or LOS off: the link answers "not accepting applications" and the
 *   APIs refuse (403); nothing is deleted.
 */
import dbConnect from '@/lib/mongodb';
import Org, { type IOrg } from '@/models/Org';

import { CORREM_ORG_UID } from '@/lib/orgIds';
import { homeOrgSlug } from '@/lib/homeOrg';
import { orgLogoUrl } from '@/lib/orgLogo';
import { suiteEnabled } from '@/lib/suite/config';

export { CORREM_ORG_UID };
// The Console's slug rule (3-40 characters, a-z 0-9 and single hyphens).
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

export interface OrgInfo {
  orgUid: string; slug: string; name: string; status: 'active' | 'disabled'; apps: IOrg['apps'];
  /** P8: the org's files storage (from the Console). */
  storage: { blocked: boolean; filesUsedBytes?: number; filesLimitBytes?: number };
  /** The public URL of the org's logo (GET /api/org-logo/<slug>), or null when it has none. */
  logoUrl: string | null;
  /** Suite: an operator suspended the whole org (org.suspended); nothing is served for it meanwhile. */
  suspended?: boolean;
}

const BUILT_IN_CORREM: OrgInfo = {
  orgUid: CORREM_ORG_UID, slug: 'correm', name: 'Correm', status: 'active', apps: { los: true, crm: true, lms: true }, storage: { blocked: false }, logoUrl: null,
};

/** The home org's slug (HOME_ORG_SLUG, else DEFAULT_ORG_SLUG, else "correm"): the org of the links without a slug. */
export const defaultOrgSlug = (): string => homeOrgSlug();

export const isOrgSlug = (s: unknown): s is string => typeof s === 'string' && SLUG_RE.test(s) && !s.includes('--');

const toInfo = (o: IOrg): OrgInfo => ({
  orgUid: o._id, slug: o.slug, name: o.name, status: o.status,
  apps: { los: !!o.apps?.los, crm: !!o.apps?.crm, lms: !!o.apps?.lms },
  // Suite mode: the Console's storage quota is gone (owner, 18 Dec): whatever it last sent is ignored, never "storage full".
  storage: suiteEnabled()
    ? { blocked: false }
    : { blocked: o.storage?.blocked === true, filesUsedBytes: o.storage?.filesUsedBytes, filesLimitBytes: o.storage?.filesLimitBytes },
  logoUrl: orgLogoUrl(o.slug, o.logo?.sha256),
  ...(o.orgSuspended ? { suspended: true } : {}),
});

/** The org record without the logo's bytes (only GET /api/org-logo reads those). */
const NO_LOGO_BYTES = { 'logo.data': 0 } as const;

/** The org with this slug, or null. */
export async function findOrgBySlug(slug: string): Promise<OrgInfo | null> {
  if (!isOrgSlug(slug)) return null;
  await dbConnect();
  const org = await Org.findOne({ slug }, NO_LOGO_BYTES).lean<IOrg>();
  if (org) return toInfo(org);
  return slug === BUILT_IN_CORREM.slug ? BUILT_IN_CORREM : null;
}

export async function findOrgByUid(orgUid: string): Promise<OrgInfo | null> {
  await dbConnect();
  const org = await Org.findById(orgUid, NO_LOGO_BYTES).lean<IOrg>();
  if (org) return toInfo(org);
  return orgUid === CORREM_ORG_UID ? BUILT_IN_CORREM : null;
}

export const takesApplications = (org: OrgInfo): boolean => org.status === 'active' && org.apps.los && !org.suspended;

export type PublicOrgPage =
  | { state: 'not-found' }
  /** Disabled or LOS off: a generic "not active" page, with neither the org's name nor a form. */
  | { state: 'inactive' }
  | { state: 'open'; org: OrgInfo };

/** What an org's public LOS page (/<slug>, /<slug>/apply, /<slug>/emi-calculator) shows; no slug = the home org. */
export async function publicOrgPage(slug?: string): Promise<PublicOrgPage> {
  const org = await findOrgBySlug((slug ?? defaultOrgSlug()).toLowerCase());
  if (!org) return { state: 'not-found' };
  if (!takesApplications(org)) return { state: 'inactive' };
  return { state: 'open', org };
}

export const STORAGE_FULL_MESSAGE = (orgName: string) => `${orgName} cannot accept documents right now. Please try again later.`;

/**
 * P8: whether the org may store `incomingBytes` more: no while the Console has it blocked (its files are at the
 * limit, all apps together), or when these files would take it over the limit. null = allowed.
 */
export function storageRefusal(org: OrgInfo, incomingBytes: number): string | null {
  const { blocked, filesUsedBytes, filesLimitBytes } = org.storage;
  if (blocked) return STORAGE_FULL_MESSAGE(org.name);
  if (typeof filesUsedBytes === 'number' && typeof filesLimitBytes === 'number' && filesUsedBytes + incomingBytes > filesLimitBytes) return STORAGE_FULL_MESSAGE(org.name);
  return null;
}

export type ApplyOrg =
  | { ok: true; org: OrgInfo }
  | { ok: false; status: 404 | 403; code: 'ORG_NOT_FOUND' | 'ORG_UNAVAILABLE'; error: string };

/**
 * The org an apply request is for: its `orgSlug` (from /<slug>/apply), or the
 * default org when none is given. Refused when unknown (404) or not taking
 * applications (403).
 */
export async function resolveApplyOrg(orgSlug: unknown): Promise<ApplyOrg> {
  const slug = orgSlug === undefined || orgSlug === null || orgSlug === '' ? defaultOrgSlug() : orgSlug;
  const org = typeof slug === 'string' ? await findOrgBySlug(slug.trim().toLowerCase()) : null;
  if (!org) return { ok: false, status: 404, code: 'ORG_NOT_FOUND', error: 'This application link is not valid.' };
  if (!takesApplications(org)) {
    return { ok: false, status: 403, code: 'ORG_UNAVAILABLE', error: `${org.name} is not accepting applications right now.` };
  }
  return { ok: true, org };
}
