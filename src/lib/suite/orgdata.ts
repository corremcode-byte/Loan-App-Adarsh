/**
 * The suite's permanent organisation delete, for LOS (called by correm-platform's directory, orgDelete.ts):
 *
 *   POST /api/public/suite/orgs/<suite org>/summary          counts only (no names, no contents)
 *   POST /api/public/suite/orgs/<suite org>/export           one tar: db/orgs.json, db/applications.json (MongoDB
 *                                                            Extended JSON, ids and dates kept), files/<n>.bin (GridFS
 *                                                            documents) + files/index.json, MANIFEST.json last
 *                                                            (every entry's sha256, complete: true, org: <suite org>)
 *   POST /api/public/suite/orgs/<suite org>/delete           marks the org deleted first (its link and sign-in stop at
 *                                                            once), then removes its documents, applications, logo and
 *                                                            sessions. Safe to repeat. The org record stays (slug kept,
 *                                                            so a restore has a place to go).
 *   POST /api/public/suite/orgs/<suite org>/restore?part=N   the export again, in parts (staged on disk)
 *   POST /api/public/suite/orgs/<suite org>/restore?commit=<sha256 of all parts>   checks and puts it back (refused
 *                                                            while the org has any applications)
 * Answers carry `services` and `auth` as the platform's preview and delete read them, plus flat totals.
 *
 * MongoDB here is a single server (no replica set, so no transactions): the order above is what keeps a half-done
 * delete safe (the org is already closed) and a repeat finishes it.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Writable } from 'stream';
import mongoose from 'mongoose';
import { db } from './store';
import { countForOrg, endForOrg } from './sessions';
import { tarEntries, tarWriter } from './tar';

export const APP = 'los';
const BUCKET = 'applicationDocuments';
const EJSON = mongoose.mongo.BSON.EJSON;

export class OrgDataError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type Doc = Record<string, unknown> & { _id: unknown };

async function orgOf(suiteOrg: number): Promise<Doc | null> {
  return (await db()).collection<Doc>('orgs').findOne({ suiteOrgId: suiteOrg });
}

/** The GridFS files of an org: those its applications point at, and any whose metadata names one of them. */
async function orgFiles(orgUid: string): Promise<Doc[]> {
  const d = await db();
  const apps = await d.collection<Doc>('applications').find({ orgUid }, { projection: { _id: 1, 'documents.fileId': 1 } }).toArray();
  const appIds = apps.map((a) => String(a._id));
  const fileIds = apps.flatMap((a) => ((a.documents as { fileId?: unknown }[] | undefined) ?? []).map((x) => x.fileId).filter(Boolean));
  if (!appIds.length && !fileIds.length) return [];
  return d.collection<Doc>(`${BUCKET}.files`).find({ $or: [{ _id: { $in: fileIds } }, { 'metadata.applicationId': { $in: appIds } }] } as never).sort({ _id: 1 }).toArray();
}

export async function summary(suiteOrg: number) {
  const org = await orgOf(suiteOrg);
  if (!org) {
    return { app: APP, org: suiteOrg, linked: false, deleted: false, tables: {}, rows: 0, files: 0, bytes: 0, services: { los: { rows: 0, files: 0, bytes: 0 } }, auth: { sessions: 0 } };
  }
  const orgUid = String(org._id);
  const applications = await (await db()).collection('applications').countDocuments({ orgUid });
  const files = await orgFiles(orgUid);
  const bytes = files.reduce((a, f) => a + Number(f.length ?? 0), 0);
  const tables = { orgs: 1, applications, [`${BUCKET}.files`]: files.length };
  const rows = 1 + applications;
  const sessions = await countForOrg(suiteOrg);
  return {
    app: APP, org: suiteOrg, linked: true, deleted: !!org.suiteDeletedAt, tables, rows, files: files.length, bytes,
    services: { los: { rows, files: files.length, bytes } }, auth: { sessions },
  };
}

async function readFile(id: unknown): Promise<Buffer> {
  const bucket = new mongoose.mongo.GridFSBucket(await db(), { bucketName: BUCKET });
  const chunks: Buffer[] = [];
  await new Promise<void>((resolve, reject) => {
    bucket.openDownloadStream(id as mongoose.Types.ObjectId).on('data', (c: Buffer) => chunks.push(c)).once('end', () => resolve()).once('error', reject);
  });
  return Buffer.concat(chunks);
}

/** The org's archive as one buffer (LOS keeps documents only until the CRM has them, so it is small). */
export async function exportOrg(suiteOrg: number): Promise<Buffer> {
  const org = await orgOf(suiteOrg);
  if (!org) throw new OrgDataError('This organisation has no LOS data', 404);
  const orgUid = String(org._id);
  const out: Buffer[] = [];
  const sink = new Writable({ write(chunk, _enc, cb) { out.push(Buffer.from(chunk)); cb(); } });
  const w = tarWriter(sink);
  const json = (v: unknown) => Buffer.from(EJSON.stringify(v, { relaxed: false }));
  await w.buffer('db/orgs.json', json([org]));
  await w.buffer('db/applications.json', json(await (await db()).collection('applications').find({ orgUid }).sort({ _id: 1 }).toArray()));
  const files = await orgFiles(orgUid);
  const index: unknown[] = [];
  for (const [n, f] of files.entries()) {
    await w.buffer(`files/${n}.bin`, await readFile(f._id));
    index.push({ n, file: f });
  }
  await w.buffer('files/index.json', json(index));
  const manifest = { app: APP, org: suiteOrg, orgUid, at: new Date().toISOString(), tables: ['orgs', 'applications', `${BUCKET}.files`], entries: [...w.written], complete: true };
  await w.buffer('MANIFEST.json', Buffer.from(JSON.stringify(manifest)));
  await w.end();
  return Buffer.concat(out);
}

export async function deleteOrg(suiteOrg: number) {
  const org = await orgOf(suiteOrg);
  if (!org) return { ok: true, app: APP, org: suiteOrg, removed: { rows: 0, files: 0 }, services: { los: { rows: 0, files: 0, bytes: 0 } }, auth: { sessions: 0 } };
  const d = await db();
  const orgUid = String(org._id);
  // 1. Closed at once: the public link shows "not active", sign-in answers 410.
  await d.collection('orgs').updateOne({ _id: org._id } as never, { $set: { suiteDeletedAt: org.suiteDeletedAt ?? new Date(), status: 'disabled', 'apps.los': false } });
  // 2. Documents, 3. applications, 4. logo, 5. sessions.
  const files = await orgFiles(orgUid);
  const bucket = new mongoose.mongo.GridFSBucket(d, { bucketName: BUCKET });
  let filesGone = 0;
  for (const f of files) {
    try { await bucket.delete(f._id as mongoose.Types.ObjectId); filesGone++; } catch (e) { if (!/FileNotFound|not found/i.test(String((e as Error).message))) throw e; }
  }
  const apps = (await d.collection('applications').deleteMany({ orgUid })).deletedCount;
  await d.collection('orgs').updateOne({ _id: org._id } as never, { $unset: { logo: 1 } });
  const sessions = await endForOrg(suiteOrg);
  return { ok: true, app: APP, org: suiteOrg, removed: { rows: apps, files: filesGone }, services: { los: { rows: apps, files: filesGone, bytes: 0 } }, auth: { sessions } };
}

// ── restore ────────────────────────────────────────────────────────────────────────────────────────────────────
const MAX_PART = 1024 * 1024;
const stateDir = (suiteOrg: number) => path.join(process.env.SUITE_RESTORE_DIR || path.join(os.tmpdir(), 'los-suite-restore'), String(suiteOrg));

export async function restorePart(suiteOrg: number, part: number, body: Buffer) {
  if (!Number.isSafeInteger(part) || part < 0 || part > 100_000) throw new OrgDataError('Bad part');
  if (body.length > MAX_PART) throw new OrgDataError('Part too large', 413);
  const dir = stateDir(suiteOrg);
  if (part === 0) fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const have = fs.readdirSync(dir).filter((f) => /^part-\d+$/.test(f)).length;
  if (part < have) return { ok: true, parts: have };
  if (part !== have) throw new OrgDataError(`Expected part ${have}`, 409);
  fs.writeFileSync(path.join(dir, `part-${part}`), body, { mode: 0o600 });
  return { ok: true, parts: part + 1 };
}

export async function restoreCommit(suiteOrg: number, want: string) {
  const dir = stateDir(suiteOrg);
  const parts = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^part-\d+$/.test(f)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5))) : [];
  if (!parts.length) throw new OrgDataError('No parts were sent', 409);
  const tar = Buffer.concat(parts.map((p) => fs.readFileSync(path.join(dir, p))));
  if (crypto.createHash('sha256').update(tar).digest('hex') !== want) throw new OrgDataError('The parts do not match the commit sha256', 409);

  const entries = new Map<string, Buffer>();
  let manifest: { complete?: boolean; org?: number; entries?: { name: string; size: number; sha256: string }[] } | null = null;
  for await (const e of tarEntries([tar])) {
    const chunks: Buffer[] = [];
    for await (const b of e.body) chunks.push(b);
    const data = Buffer.concat(chunks);
    if (e.name === 'MANIFEST.json') manifest = JSON.parse(data.toString('utf8'));
    else entries.set(e.name, data);
  }
  if (!manifest?.complete || !Array.isArray(manifest.entries) || manifest.org !== suiteOrg) throw new OrgDataError('The backup is incomplete or of another organisation', 409);
  for (const m of manifest.entries) {
    const b = entries.get(m.name);
    if (!b || b.length !== m.size || crypto.createHash('sha256').update(b).digest('hex') !== m.sha256) throw new OrgDataError(`The backup does not match its manifest (${m.name})`, 409);
  }
  const load = (name: string) => EJSON.parse(entries.get(name)?.toString('utf8') ?? '[]', { relaxed: true }) as Doc[];
  const [orgDoc] = load('db/orgs.json');
  if (!orgDoc || orgDoc.suiteOrgId !== suiteOrg) throw new OrgDataError('The backup has no org record for this organisation', 409);
  const orgUid = String(orgDoc._id);
  const d = await db();
  const current = await orgOf(suiteOrg);
  if (current && String(current._id) !== orgUid) throw new OrgDataError('This organisation is linked to another LOS org', 409);
  if (await d.collection('applications').countDocuments({ orgUid })) throw new OrgDataError('This organisation has LOS data again; nothing was restored', 409);

  const bucket = new mongoose.mongo.GridFSBucket(d, { bucketName: BUCKET });
  const index = load('files/index.json') as unknown as { n: number; file: Doc & { filename: string; metadata?: Record<string, unknown> } }[];
  let files = 0;
  for (const { n, file } of index) {
    const bytes = entries.get(`files/${n}.bin`);
    if (!bytes) throw new OrgDataError(`files/${n}.bin is missing`, 409);
    await bucket.delete(file._id as mongoose.Types.ObjectId).catch(() => undefined);
    await new Promise<void>((resolve, reject) => {
      const up = bucket.openUploadStreamWithId(file._id as mongoose.Types.ObjectId, file.filename, { metadata: file.metadata });
      up.once('finish', () => resolve()).once('error', reject);
      up.end(bytes);
    });
    files++;
  }
  const apps = load('db/applications.json');
  if (apps.some((a) => a.orgUid !== orgUid)) throw new OrgDataError('The backup has applications of another org', 409);
  if (apps.length) await d.collection('applications').insertMany(apps as never[], { ordered: true });
  const { suiteDeletedAt: _gone, ...orgBack } = orgDoc;
  void _gone;
  await d.collection('orgs').replaceOne({ _id: orgDoc._id } as never, orgBack, { upsert: true });
  fs.rmSync(dir, { recursive: true, force: true });
  return { ok: true, app: APP, org: suiteOrg, restored: { rows: 1 + apps.length, files } };
}
