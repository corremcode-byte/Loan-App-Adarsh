import mongoose, { Schema } from 'mongoose';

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
  },
  { timestamps: true, collection: 'orgs' },
);

export default (mongoose.models.Org as mongoose.Model<IOrg>) || mongoose.model<IOrg>('Org', OrgSchema);
