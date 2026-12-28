import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { environment } from './environment';

// Keeps bytes under a key, in a folder that nobody opens directly.

export interface Storage {
  save(key: string, bytes: Uint8Array): Promise<void>;
  // Returns null when nothing is kept under this key.
  load(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  remove(key: string): Promise<void>;
}

// The build must not follow this path, because it would pack the whole repository into the server bundle.
const placeOf = (key: string) => join(/* turbopackIgnore: true */ environment.fileFolder, key);

export const storage: Storage = {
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
};
