import mongoose, { Schema } from 'mongoose';
import type { OrgLogo } from '@/lib/orgLogo';

/**
 * Multi-org (P5): LOS's copy of an org of the Correm Console registry. Written
 * only by the Console (PUT /api/internal/console/orgs/:id, lib/consoleLink.ts);
 * read to find the org of an apply link (/<slug>/apply) and whether it may take
 * applications. _id is the Console's org uuid (orgUid everywhere else).
 */
export interface IOrg {
  _id: string;
  slug: string;
  name: string;
  status: 'active' | 'disabled';
  apps: { los: boolean; crm: boolean; lms: boolean };
  limits: { filesBytes?: number; dbBytes?: number };
  /** P8: the org's files storage as the Console last worked it out (all apps together). blocked = no new uploads. */
  storage?: { blocked: boolean; filesUsedBytes?: number; filesLimitBytes?: number };
  /** The org's logo from the Console (lib/orgLogo.ts); absent = none. Read without `data` except by GET /api/org-logo. */
  logo?: OrgLogo;
  /**
   * Suite mode (lib/suite/): the Correm Suite organisation this org is (one each way). Its unique index comes only from
   * scripts/suite/001_suite_collections.mjs (owner runs it), never from the schema, so a deploy changes no index.
   */
  suiteOrgId?: number;
  /** Set by the suite's permanent org delete: from then on the org's link and sign-in answer "gone". */
  suiteDeletedAt?: Date;
  /** Suite event org.suspended / org.resumed: an operator suspended the whole org; its public link stops meanwhile. */
  orgSuspended?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const OrgSchema = new Schema<IOrg>(
  {
    _id: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    status: { type: String, enum: ['active', 'disabled'], required: true },
    apps: {
      los: { type: Boolean, default: false },
      crm: { type: Boolean, default: false },
      lms: { type: Boolean, default: false },
    },
    limits: {
      filesBytes: { type: Number },
      dbBytes: { type: Number },
    },
    storage: {
      blocked: { type: Boolean, default: false },
      filesUsedBytes: { type: Number },
      filesLimitBytes: { type: Number },
    },
    logo: {
      type: new Schema(
        {
          mime: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp'], required: true },
          sha256: { type: String, required: true },
          data: { type: Buffer, required: true },
          size: { type: Number, required: true },
        },
        { _id: false },
      ),
      required: false,
    },
    suiteOrgId: { type: Number, required: false },
    suiteDeletedAt: { type: Date, required: false },
    orgSuspended: { type: Boolean, required: false },
  },
  { timestamps: true, collection: 'orgs' },
);

export default (mongoose.models.Org as mongoose.Model<IOrg>) || mongoose.model<IOrg>('Org', OrgSchema);
