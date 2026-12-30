import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { clock } from '@/platform/clock';
import { change, database, type Change, type Duplicates } from '@/platform/database';
import { Refusal } from '@/platform/refusal';
import { storage } from '@/platform/storage';
import { removeUnused } from './removing';
import { files } from './tables';

// PRIVATE FILES
// Such as a photo of an ID. Every file has a row here before its bytes are saved, and records point to that row. So the
// database knows each file, refuses to forget one that a record still needs, and no file is left behind that nobody knows
// about. A file is opened only through the module that owns the record.

export const LARGEST_FILE = 4 * 1024 * 1024;

const kinds = [
  { extension: 'jpg', type: 'image/jpeg', fits: (bytes: Uint8Array) => startsWith(bytes, [0xff, 0xd8, 0xff]) },
  { extension: 'png', type: 'image/png', fits: (bytes: Uint8Array) => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { extension: 'pdf', type: 'application/pdf', fits: (bytes: Uint8Array) => startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) },
];

function startsWith(bytes: Uint8Array, first: number[]): boolean {
  return first.every((byte, index) => bytes[index] === byte);
}

export interface StoredFile {
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface Upload {
  bytes: Uint8Array;
  extension: string;
}

// The kind comes from the content, because the name and the type that a browser sends can say anything.
export function readUpload(value: unknown, field: string): Upload {
  if (!(value instanceof Uint8Array) || value.length === 0) throw new Refusal('Choose a photo or a PDF.', field);
  if (value.length > LARGEST_FILE) throw new Refusal('The file can have up to 4 MB.', field);
  const kind = kinds.find(({ fits }) => fits(value));
  if (!kind) throw new Refusal('The file has to be a JPG, a PNG or a PDF.', field);
  return { bytes: value, extension: kind.extension };
}

// Saves the file and then runs the change that makes a record of it. Both stay, or neither does. The person hears why the
// change failed, also when the file could not be deleted again. A job does that later.
export async function storeFile(upload: Upload, work: (tx: Change, fileKey: string) => Promise<void>, duplicates?: Duplicates): Promise<void> {
  const key = `${randomUUID()}.${upload.extension}`;
  await database().insert(files).values({ key, unusedSince: clock.now() });
  try {
    await storage.save(key, upload.bytes);
    await change(async (tx) => {
      await tx.update(files).set({ unusedSince: null }).where(eq(files.key, key));
      await work(tx, key);
    }, duplicates);
  } catch (error) {
    await removeUnused(key).catch((problem) => console.error('An upload without a record was not deleted.', problem));
    throw error;
  }
}

// Gives up a file together with its record. The bytes go when the change is saved, and a job tries again when they cannot
// be deleted.
export async function dropFile(tx: Change, key: string): Promise<void> {
  await tx.update(files).set({ unusedSince: clock.now() }).where(eq(files.key, key));
  tx.afterSaving(() => removeUnused(key));
}

export async function openFile(key: string): Promise<StoredFile> {
  const kind = kinds.find(({ extension }) => key.endsWith(`.${extension}`));
  if (!kind || !/^[0-9a-f-]{36}\.[a-z]+$/.test(key)) throw new Error('This is not the key of a file.');
  const bytes = await storage.load(key);
  if (!bytes) throw new Refusal('This file was just deleted or replaced.');
  return { type: kind.type, bytes };
}
