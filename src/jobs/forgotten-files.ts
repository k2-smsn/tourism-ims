import { filesOfProofs } from '@/modules/payment-proofs';
import { filesOfTravelers } from '@/modules/travelers';
import { hoursFromNow } from '@/platform/clock';
import { database } from '@/platform/database';
import { removeFile, uploadsBefore } from '@/platform/files';
import { oneByOne } from '@/platform/one-by-one';
import { plural } from '@/platform/words';

// Every module with a table that points to uploaded files has to be in this list, because a file that none of them knows
// is deleted.
const owners = [filesOfTravelers, filesOfProofs];

// Deletes uploaded files that no record points to. One stays behind when the server stops between saving a file and its
// record, or when an old file could not be deleted. An upload takes less than an hour, so a newer file may still get its
// record.
export async function removeForgottenFiles(): Promise<number> {
  const uploads = await uploadsBefore(hoursFromNow(-1));
  const known = new Set<string>();
  for (const filesOf of owners) for (const key of await filesOf(database())) known.add(key);
  return oneByOne(
    uploads.filter((key) => !known.has(key)),
    async (key) => {
      await removeFile(key);
      return 1;
    },
    (count) => `${plural(count, 'forgotten file')} could not be deleted.`,
  );
}
