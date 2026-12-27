import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { environment } from './environment';
import { Refusal } from './refusal';

// Private files, such as a photo of an ID. A file is opened only through the module that owns it.

export const LARGEST_FILE = 4 * 1024 * 1024;

const kinds = [
  { extension: 'jpg', type: 'image/jpeg', fits: (bytes: Uint8Array) => startsWith(bytes, [0xff, 0xd8, 0xff]) },
  { extension: 'png', type: 'image/png', fits: (bytes: Uint8Array) => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { extension: 'pdf', type: 'application/pdf', fits: (bytes: Uint8Array) => startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) },
];

function startsWith(bytes: Uint8Array, first: number[]): boolean {
  return first.every((byte, index) => bytes[index] === byte);
}

// The build must not follow this path, because it would pack the whole repository into the server bundle.
const placeOf = (key: string) => join(/* turbopackIgnore: true */ environment.fileFolder, key);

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

// Stores the file, runs the work that remembers its key, and removes the file again when that work fails.
export async function withStoredFile<Result>(upload: Upload, work: (key: string) => Promise<Result>): Promise<Result> {
  const key = `${randomUUID()}.${upload.extension}`;
  await mkdir(environment.fileFolder, { recursive: true });
  await writeFile(placeOf(key), upload.bytes);
  try {
    return await work(key);
  } catch (error) {
    await removeFile(key);
    throw error;
  }
}

export async function removeFile(key: string): Promise<void> {
  await rm(placeOf(key), { force: true });
}

export async function openFile(key: string): Promise<StoredFile> {
  const kind = kinds.find(({ extension }) => key.endsWith(`.${extension}`));
  if (!kind || !/^[0-9a-f-]{36}\.[a-z]+$/.test(key)) throw new Error('This is not the key of a file.');
  return { type: kind.type, bytes: new Uint8Array(await readFile(placeOf(key))) };
}
