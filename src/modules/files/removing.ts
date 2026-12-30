import { and, eq, isNotNull, lt } from 'drizzle-orm';
import { hoursFromNow } from '@/platform/clock';
import { change, database } from '@/platform/database';
import { oneByOne } from '@/platform/one-by-one';
import { storage } from '@/platform/storage';
import { plural } from '@/platform/words';
import { files } from './tables';

// Deletes one file that no record needs, and returns the number of files that were still there. The row goes first,
// because the database refuses that when a record points to it. It comes back when the bytes cannot be deleted.
export async function removeUnused(key: string): Promise<number> {
  return change(async (tx) => {
    const gone = await tx.delete(files).where(and(eq(files.key, key), isNotNull(files.unusedSince))).returning();
    if (gone.length > 0) await storage.remove(key);
    return gone.length;
  });
}

// Deletes every file that no record needs. One stays behind when the server stops in the middle of an upload, or when the
// storage could not delete it. An upload takes less than an hour, so a newer file may still get its record.
export async function removeForgottenFiles(): Promise<number> {
  const forgotten = await database().select({ key: files.key }).from(files).where(lt(files.unusedSince, hoursFromNow(-1)));
  return oneByOne(
    forgotten.map(({ key }) => key),
    removeUnused,
    (count) => `${plural(count, 'forgotten file')} could not be deleted.`,
  );
}
