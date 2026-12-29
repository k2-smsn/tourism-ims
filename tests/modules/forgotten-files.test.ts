import { readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import { removeForgottenFiles } from '@/jobs/forgotten-files';
import { addTraveler, removeTraveler, sendDocument } from '@/modules/travelers';
import { withStoredFile } from '@/platform/files';
import { storage } from '@/platform/storage';
import { addBooking, addTour, addTrip, PHOTO, sendPayment } from '../support/shop';
import { one, type TestPerson } from '../support/world';

const folder = () => process.env.FILE_FOLDER ?? '';
const names = async () => (await readdir(folder())).sort();
const uploads = async () => (await names()).filter((name) => name.endsWith('.png'));

// Every file that is there now was saved this long ago.
async function age(minutes: number): Promise<void> {
  const then = new Date(Date.now() - minutes * 60_000);
  for (const name of await names()) await utimes(join(folder(), name), then, then);
}

const newestKey = async (table: string) => (await one<{ file_key: string }>(sql`SELECT file_key FROM ${sql.identifier(table)} ORDER BY id DESC LIMIT 1`)).file_key;

async function travelerOf(): Promise<{ customer: TestPerson; travelerId: number; invoiceId: number }> {
  const trip = await addBooking({ departureId: await addTour({ serviceId: await addTrip('scheduled', { documents: ['id'] }) }) });
  await addTraveler(trip.customer, {
    bookingId: trip.bookingId, name: 'Lia Santos', birthdate: '1990-04-12', passportNumber: '', passportExpiresOn: '', needs: '', emergencyContact: 'Ana Santos',
  });
  const { id } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM travelers`);
  return { customer: trip.customer, travelerId: Number(id), invoiceId: trip.invoiceId };
}

function storageCannotDelete() {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = vi.spyOn(storage, 'remove').mockRejectedValue(new Error('The storage is down.'));
  return { logged, broken };
}

afterEach(() => vi.restoreAllMocks());

it('a document is replaced and removed also while no file can be deleted, and the files go later', async () => {
  const { customer, travelerId } = await travelerOf();
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  const { logged, broken } = storageCannotDelete();
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  await removeTraveler(customer, { travelerId });
  expect(broken).toHaveBeenCalledTimes(2);
  expect(logged).toHaveBeenCalledTimes(2);
  expect(await uploads()).toHaveLength(2);

  await age(61);
  await expect(removeForgottenFiles()).rejects.toThrow('2 forgotten files could not be deleted.');
  broken.mockRestore();
  expect(await removeForgottenFiles()).toBe(2);
  expect(await uploads()).toEqual([]);
  expect(await removeForgottenFiles()).toBe(0);
});

it('an upload that is refused says why, also while its file cannot be deleted', async () => {
  storageCannotDelete();
  const refused = withStoredFile({ bytes: PHOTO, extension: 'png' }, async () => {
    throw new Error('The trip has started.');
  });
  await expect(refused).rejects.toThrow('The trip has started.');
});

it('only old uploads without a record are deleted', async () => {
  const { customer, travelerId, invoiceId } = await travelerOf();
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  await sendPayment({ customer, invoiceId }, '6,000');
  const known = [await newestKey('traveler_documents'), await newestKey('payment_proofs')];
  // These belong to other parts of the system, and nobody uploaded them.
  const others = ['showcase.json', 'examples-started', 'showcase.json.draft'];
  for (const name of others) await writeFile(join(folder(), name), 'x');
  const forgotten = '11111111-2222-4333-8444-555555555555.png';
  await writeFile(join(folder(), forgotten), PHOTO);

  await age(59);
  await removeForgottenFiles();
  expect(await names()).toContain(forgotten);
  await age(61);
  expect(await removeForgottenFiles()).toBeGreaterThan(0);
  expect(await names()).toEqual([...known, ...others].sort());
});
