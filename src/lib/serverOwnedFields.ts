/**
 * Application fields only the server writes. POST /api/applications strips
 * them from the request body before saving, so an applicant can't set their
 * own status, admin notes, eligibility, or CRM sync state (for example
 * crmSyncStatus: "sent" to skip the CRM push). `documents` is built only from
 * the uploaded files, never from the JSON.
 */
export const SERVER_OWNED_FIELDS = [
  '_id', 'id', '__v', 'createdAt', 'updatedAt', 'status', 'adminNotes', 'eligibilityScore', 'eligibilityStatus',
  'crmLeadId', 'crmSyncStatus', 'crmSyncAttempts', 'crmLastError', 'crmSyncedAt', 'crmRetryable',
  'crmValidationErrors', 'crmNextAttemptAt', 'crmSyncLockedUntil', 'documents',
  // Verification is proven by the emailVerificationToken, never claimed by the client.
  'isPhoneVerified', 'isEmailVerified', 'emailVerifiedAt',
  // The org comes from the apply link (orgSlug), checked by the server (lib/orgs.ts).
  'orgUid',
] as const;

/** A copy of the body without the server-owned fields. */
export function stripServerOwnedFields<T extends Record<string, unknown>>(body: T): T {
  const copy = { ...body };
  for (const field of SERVER_OWNED_FIELDS) delete copy[field];
  return copy;
}
