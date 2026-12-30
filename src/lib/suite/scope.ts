/**
 * Org scoping for staff (suite mode). Every staff read or write of LOS data goes through these, so a query can never
 * leave the signed-in person's org:
 *
 *   applications            orgUid
 *   orgs                    _id (= orgUid)
 *   applicationDocuments.*  GridFS: metadata.applicationId -> an application of the org
 *   email_otps, otp_rate_limits   borrower OTP state, keyed by email / IP, short-lived (TTL): not org data, never
 *                           shown to staff
 *   suite_sessions          suiteOrgId
 */
import type { StaffSession } from './sessions';

export class CrossOrgError extends Error {
  readonly status = 404;
  constructor() {
    super('Not found');
  }
}

/** The filter of the staff member's org, merged over `filter` (whatever orgUid `filter` names is overwritten). */
export function orgScoped<T extends Record<string, unknown>>(session: Pick<StaffSession, 'orgUid'>, filter: T = {} as T): T & { orgUid: string } {
  if (!session?.orgUid) throw new CrossOrgError();
  return { ...filter, orgUid: session.orgUid };
}

/** Throws (404, so other orgs' ids are not even confirmed) when a loaded document is not of the staff member's org. */
export function assertSameOrg(session: Pick<StaffSession, 'orgUid'>, doc: { orgUid?: unknown } | null | undefined): void {
  if (!doc || !session?.orgUid || doc.orgUid !== session.orgUid) throw new CrossOrgError();
}
