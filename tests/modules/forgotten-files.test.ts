import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, expect, it, vi } from 'vitest';
import * as files from '@/modules/files';
import { dropFile, openFile, storeFile } from '@/modules/files';
import { removeForgottenFiles } from '@/modules/files/system';
import { addTraveler, removeTraveler, sendDocument } from '@/modules/travelers';
import { change, database } from '@/platform/database';
import { storage } from '@/platform/storage';
import { addBooking, addTour, addTrip, PHOTO, sendPayment } from '../support/shop';
import { daysLater, one, rows, whileChanging, type TestPerson } from '../support/world';

const folder = () => process.env.FILE_FOLDER ?? '';
const names = async () => (await readdir(folder())).sort();
const uploads = async () => (await names()).filter((name) => name.endsWith('.png'));
const known = async () => (await rows<{ key: string }>(sql`SELECT key FROM files ORDER BY key`)).map(({ key }) => key);
const later = <Result>(minutes: number, work: () => Promise<Result>) => daysLater(minutes / (24 * 60), work);
const upload = { bytes: PHOTO, extension: 'png' };

const newestKey = async (table: string) => (await one<{ file_key: string }>(sql`SELECT file_key FROM ${sql.identifier(table)} ORDER BY id DESC LIMIT 1`)).file_key;

async function travelerOf(): Promise<{ customer: TestPerson; travelerId: number; invoiceId: number }> {
  const trip = await addBooking({ departureId: await addTour({ serviceId: await addTrip('scheduled', { documents: ['id'] }) }) });
  await addTraveler(trip.customer, {
    bookingId: trip.bookingId, name: 'Lia Santos', birthdate: '1990-04-12', passportNumber: '', passportExpiresOn: '', needs: '', emergencyContact: 'Ana Santos',
  });
  const { id } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM travelers`);
  return { customer: trip.customer, travelerId: Number(id), invoiceId: trip.invoiceId };
}

function storageCannot(what: 'save' | 'remove') {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = vi.spyOn(storage, what).mockRejectedValue(new Error('The storage is down.'));
  return { logged, broken };
}

afterEach(() => vi.restoreAllMocks());

it('offers these functions and no other', () => {
  expect(Object.keys(files).sort()).toEqual(['LARGEST_FILE', 'dropFile', 'openFile', 'readUpload', 'storeFile']);
});

it('a document is replaced and removed also while no file can be deleted, and the files go later', async () => {
  const { customer, travelerId } = await travelerOf();
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  const { logged, broken } = storageCannot('remove');
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  await removeTraveler(customer, { travelerId });
  expect(broken).toHaveBeenCalledTimes(2);
  expect(logged).toHaveBeenCalledTimes(2);
  expect(await uploads()).toHaveLength(2);
  expect(await known()).toEqual(await uploads());

  await later(61, async () => {
    await expect(removeForgottenFiles()).rejects.toThrow('2 forgotten files could not be deleted.');
    expect(await known()).toHaveLength(2);
    broken.mockRestore();
    expect(await removeForgottenFiles()).toBe(2);
    expect([await uploads(), await known()]).toEqual([[], []]);
    expect(await removeForgottenFiles()).toBe(0);
  });
});

it('an upload that is refused says why, and leaves nothing behind', async () => {
  const refused = () => storeFile(upload, async () => Promise.reject(new Error('The trip has started.')));
  await expect(refused()).rejects.toThrow('The trip has started.');
  expect([await uploads(), await known()]).toEqual([[], []]);

  // The reason stays the same while its file cannot be deleted, and a job deletes it later.
  const { broken } = storageCannot('remove');
  await expect(refused()).rejects.toThrow('The trip has started.');
  broken.mockRestore();
  expect(await uploads()).toHaveLength(1);
  expect(await later(61, removeForgottenFiles)).toBe(1);
  expect([await uploads(), await known()]).toEqual([[], []]);
});

it('a file that cannot be saved gets no record', async () => {
  storageCannot('save');
  const work = vi.fn(async () => undefined);
  await expect(storeFile(upload, work)).rejects.toThrow('The storage is down.');
  expect(work).not.toHaveBeenCalled();
  expect(await known()).toEqual([]);
});

it('only old files without a record are deleted, and nothing that is not a file of a person', async () => {
  const { customer, travelerId, invoiceId } = await travelerOf();
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  await sendPayment({ customer, invoiceId }, '6,000');
  const used = [await newestKey('traveler_documents'), await newestKey('payment_proofs')];
  // These belong to other parts of the system, and nobody uploaded them.
  const others = ['showcase.json', 'examples-started', 'showcase.json.draft'];
  for (const name of others) await writeFile(join(folder(), name), 'x');
  // The server stopped before the record was made.
  const forgotten = '11111111-2222-4333-8444-555555555555.png';
  await storage.save(forgotten, PHOTO);
  await rows(sql`INSERT INTO files (key, unused_since) VALUES (${forgotten}, now())`);

  expect(await later(59, removeForgottenFiles)).toBe(0);
  expect(await names()).toContain(forgotten);
  expect(await later(61, removeForgottenFiles)).toBe(1);
  expect(await later(5_000_000, removeForgottenFiles)).toBe(0);
  expect(await names()).toEqual([...used, ...others].sort());
  expect(await known()).toEqual([...used].sort());
});

it('the database refuses to forget a file that a record needs', async () => {
  const { customer, travelerId, invoiceId } = await travelerOf();
  await sendDocument(customer, { travelerId, kind: 'id', file: PHOTO });
  await sendPayment({ customer, invoiceId }, '6,000');
  for (const key of [await newestKey('traveler_documents'), await newestKey('payment_proofs')]) {
    // A module that gives up the file and forgets about its own record.
    const { logged } = storageCannot('save');
    await change((tx) => dropFile(tx, key));
    expect(logged).toHaveBeenCalledTimes(1);
    await expect(later(61, removeForgottenFiles)).rejects.toThrow('1 forgotten file could not be deleted.');
    expect((await openFile(key)).bytes).toEqual(PHOTO);
    await rows(sql`UPDATE files SET unused_since = NULL WHERE key = ${key}`);
    vi.restoreAllMocks();
  }
  await expect(database().execute(sql`UPDATE payment_proofs SET file_key = 'made-up.png' WHERE id = (SELECT max(id) FROM payment_proofs)`)).rejects.toThrow(/foreign key/);
});

it('a file stays when its upload ends at the moment it is about to be deleted', async () => {
  const slow = '11111111-2222-4333-8444-555555555555.png';
  await storage.save(slow, PHOTO);
  await rows(sql`INSERT INTO files (key, unused_since) VALUES (${slow}, now())`);
  await later(61, () => whileChanging(sql`UPDATE files SET unused_since = NULL WHERE key = ${slow}`, removeForgottenFiles));
  expect((await openFile(slow)).bytes).toEqual(PHOTO);
  expect(await known()).toContain(slow);
});

it('a file that is gone is a message, and anything that is not a file is an error', async () => {
  await expect(openFile('99999999-2222-4333-8444-555555555555.png')).rejects.toMatchObject({ name: 'Refusal', message: 'This file was just deleted or replaced.' });
  for (const key of ['showcase.json', '../../.env', '11111111-2222-4333-8444-555555555555.svg', '']) {
    await expect(openFile(key), key).rejects.toThrow('This is not the key of a file.');
  }
});

it('a file is deleted once by two runs at the same moment', async () => {
  const { broken } = storageCannot('remove');
  await expect(storeFile(upload, async () => Promise.reject(new Error('No.')))).rejects.toThrow('No.');
  broken.mockRestore();
  const runs = await later(61, () => Promise.all([removeForgottenFiles(), removeForgottenFiles()]));
  expect(runs.sort()).toEqual([0, 1]);
});
