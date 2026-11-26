/**
 * Applicant documents in MongoDB GridFS (bucket "applicationDocuments"), held
 * only until the Lender CRM has confirmed it received them (crmDocumentSync.ts),
 * then deleted unless LOS_KEEP_DOCS_AFTER_SYNC=true.
 *
 * There is deliberately NO way to serve a stored file: no route reads from
 * this module, and readDocumentForCrmPush is used only by the CRM push.
 * src/__tests__/documents.test.ts checks that this stays true.
 */
import crypto from 'crypto';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongodb';

export const DOCUMENT_BUCKET = 'applicationDocuments';

async function bucket() {
  await dbConnect();
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected');
  return new mongoose.mongo.GridFSBucket(db, { bucketName: DOCUMENT_BUCKET });
}

export interface StoredDocumentFile {
  fileId: mongoose.Types.ObjectId;
  size: number;
  sha256: string;
}

/**
 * Saves one file. The metadata names the application and kind only: no
 * applicant name, and the stored file name is `<kind><ext>`, never the name
 * the applicant's file had (it can contain their name).
 */
export async function saveDocument(file: {
  applicationId: string;
  kind: string;
  clientDocumentId: string;
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}): Promise<StoredDocumentFile> {
  const b = await bucket();
  const fileId = new mongoose.Types.ObjectId();
  const buffer = Buffer.from(file.bytes);
  await new Promise<void>((resolve, reject) => {
    const upload = b.openUploadStreamWithId(fileId, file.filename, {
      metadata: { applicationId: file.applicationId, kind: file.kind, clientDocumentId: file.clientDocumentId, contentType: file.contentType },
    });
    upload.once('finish', () => resolve());
    upload.once('error', reject);
    upload.end(buffer);
  });
  return { fileId, size: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
}

/** The file's bytes, for the CRM push only. null when the file is gone. */
export async function readDocumentForCrmPush(fileId: mongoose.Types.ObjectId | string): Promise<Buffer | null> {
  const b = await bucket();
  const id = typeof fileId === 'string' ? new mongoose.Types.ObjectId(fileId) : fileId;
  const chunks: Buffer[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      b.openDownloadStream(id)
        .on('data', (c: Buffer) => chunks.push(c))
        .once('end', () => resolve())
        .once('error', reject);
    });
  } catch (err) {
    if (err instanceof Error && /FileNotFound|file not found/i.test(`${err.name} ${err.message}`)) return null;
    throw err;
  }
  return Buffer.concat(chunks);
}

/** Deletes a stored file. A file that is already gone counts as deleted. */
export async function deleteDocument(fileId: mongoose.Types.ObjectId | string): Promise<void> {
  const b = await bucket();
  const id = typeof fileId === 'string' ? new mongoose.Types.ObjectId(fileId) : fileId;
  try {
    await b.delete(id);
  } catch (err) {
    if (err instanceof Error && /FileNotFound|file not found/i.test(`${err.name} ${err.message}`)) return;
    throw err;
  }
}

/** Whether the file is still stored (tests and ops checks). */
export async function documentExists(fileId: mongoose.Types.ObjectId | string): Promise<boolean> {
  const b = await bucket();
  const id = typeof fileId === 'string' ? new mongoose.Types.ObjectId(fileId) : fileId;
  return (await b.find({ _id: id }).limit(1).toArray()).length > 0;
}
