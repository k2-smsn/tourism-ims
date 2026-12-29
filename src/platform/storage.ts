import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { environment } from './environment';

// Keeps bytes under a key, in a place that nobody opens directly: a folder, or a private bucket of Amazon S3.

interface Storage {
  save(key: string, bytes: Uint8Array): Promise<void>;
  // Returns null when nothing is kept under this key.
  load(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  remove(key: string): Promise<void>;
  // The keys that were last saved before this moment.
  olderThan(moment: Date): Promise<string[]>;
}

// The build must not follow this path, because it would pack the whole repository into the server bundle.
const placeOf = (key: string) => join(/* turbopackIgnore: true */ environment.fileFolder, key);

const folder: Storage = {
  async save(key, bytes) {
    await mkdir(environment.fileFolder, { recursive: true });
    // Renaming replaces the old bytes in one step, so nobody reads half of the new ones.
    const draft = `${placeOf(key)}.${process.pid}.draft`;
    await writeFile(draft, bytes);
    await rename(draft, placeOf(key));
  },
  async load(key) {
    try {
      return new Uint8Array(await readFile(placeOf(key)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  },
  async remove(key) {
    await rm(placeOf(key), { force: true });
  },
  async olderThan(moment) {
    const keys = await readdir(environment.fileFolder).catch(() => []);
    // A file can be removed while the others are looked at.
    const times = await Promise.all(keys.map((key) => stat(placeOf(key)).then(({ mtime }) => mtime, () => moment)));
    return keys.filter((_, index) => (times[index] ?? moment) < moment);
  },
};

// The library is loaded with the first file, so a page without files starts sooner.
const s3 = async () => {
  const library = await import('@aws-sdk/client-s3');
  client ??= new library.S3Client({});
  return { client, ...library };
};
let client: import('@aws-sdk/client-s3').S3Client | undefined;

const bucketNamed = (Bucket: string): Storage => ({
  async save(Key, Body) {
    const { client, PutObjectCommand } = await s3();
    await client.send(new PutObjectCommand({ Bucket, Key, Body, ContentType: 'application/octet-stream' }));
  },
  async load(Key) {
    const { client, GetObjectCommand, NoSuchKey } = await s3();
    try {
      const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
      return Body ? new Uint8Array(await Body.transformToByteArray()) : null;
    } catch (error) {
      if (error instanceof NoSuchKey) return null;
      throw error;
    }
  },
  async remove(Key) {
    const { client, DeleteObjectCommand } = await s3();
    await client.send(new DeleteObjectCommand({ Bucket, Key }));
  },
  async olderThan(moment) {
    const { client, paginateListObjectsV2 } = await s3();
    const keys: string[] = [];
    for await (const { Contents = [] } of paginateListObjectsV2({ client }, { Bucket })) {
      for (const { Key, LastModified } of Contents) if (Key && LastModified && LastModified < moment) keys.push(Key);
    }
    return keys;
  },
});

const place = () => (environment.fileBucket ? bucketNamed(environment.fileBucket) : folder);

export const storage: Storage = {
  save: (key, bytes) => place().save(key, bytes),
  load: (key) => place().load(key),
  remove: (key) => place().remove(key),
  olderThan: (moment) => place().olderThan(moment),
};
