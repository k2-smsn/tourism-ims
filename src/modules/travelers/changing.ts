import { and, eq, sql } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { lockBooking, requireActive, type BookingView } from '@/modules/bookings';
import { DOCUMENTS } from '@/modules/catalog';
import { dropFile, readUpload, storeFile } from '@/modules/files';
import { addDays, today } from '@/platform/clock';
import { change, type Change } from '@/platform/database';
import { optional, readChoice, readDay, readId, readLines, readPersonName, readText } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { tripFor } from './reading';
import { documents, travelers, type Traveler } from './tables';

const OLDEST = 120 * 366;
const LONGEST_PASSPORT = 11 * 366;

// Customers enter their own details, until the trip starts. Staff do it only for a customer who cannot do it online.
function requireEntering(actor: Actor, trip: BookingView): void {
  if (!actor.permissions.has('trips.own') && trip.customer.online) {
    throw new Refusal('This customer has an account and enters the details there.');
  }
  requireActive(trip);
  if (trip.startsOn <= today()) throw new Refusal('This trip has already started.');
}

// Says whether a page should offer it to somebody who sees the travelers of this trip.
export function mayEnter(actor: Actor, trip: BookingView): boolean {
  try {
    requireEntering(actor, trip);
    return true;
  } catch (error) {
    if (error instanceof Refusal) return false;
    throw error;
  }
}

// Holds the trip and makes sure that this person may enter details for it now.
async function lockTrip(tx: Change, actor: Actor, bookingId: number): Promise<BookingView> {
  const trip = { ...(await tripFor(tx, actor, bookingId)), ...(await lockBooking(tx, bookingId)) };
  requireEntering(actor, trip);
  return trip;
}

async function lockTraveler(tx: Change, actor: Actor, id: number): Promise<{ trip: BookingView; traveler: Traveler }> {
  const [found] = await tx.select().from(travelers).where(eq(travelers.id, id));
  if (!found) throw new Refusal('That traveler does not exist.');
  const trip = await lockTrip(tx, actor, found.bookingId);
  const [traveler] = await tx.select().from(travelers).where(eq(travelers.id, id));
  if (!traveler) throw new Refusal('That traveler does not exist.');
  return { trip, traveler };
}

interface Details {
  name: unknown;
  birthdate: unknown;
  passportNumber: unknown;
  passportExpiresOn: unknown;
  needs: unknown;
  emergencyContact: unknown;
}

function readPassportNumber(value: unknown): string {
  const number = readText(value, 'passportNumber', 'passport number', 12).toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(number)) throw new Refusal('A passport number has 6 to 12 letters and numbers.', 'passportNumber');
  return number;
}

function readDetails(input: Details) {
  return {
    name: readPersonName(input.name, 'name'),
    birthdate: readDay(input.birthdate, 'birthdate', 'birthdate', addDays(today(), -OLDEST), today()),
    passportNumber: optional(input.passportNumber, readPassportNumber),
    passportExpiresOn: optional(input.passportExpiresOn, (value) =>
      readDay(value, 'passportExpiresOn', 'last day of the passport', today(), addDays(today(), LONGEST_PASSPORT)),
    ),
    needs: optional(input.needs, (value) => readLines(value, 'needs', 'special needs', 500)),
    emergencyContact: readText(input.emergencyContact, 'emergencyContact', 'emergency contact', 150),
  };
}

// A passport is asked for only when the trip needs one, because nobody should give more than that.
function requireFittingPassport(trip: BookingView, { passportNumber, passportExpiresOn }: Pick<Traveler, 'passportNumber' | 'passportExpiresOn'>) {
  if (!trip.service.documents.includes('passport')) {
    if (passportNumber || passportExpiresOn) throw new Refusal('This trip does not need a passport.', 'passportNumber');
    return;
  }
  if (!passportNumber) throw new Refusal('Enter the passport number.', 'passportNumber');
  if (!passportExpiresOn) throw new Refusal('Enter the last day of the passport.', 'passportExpiresOn');
}

export async function addTraveler(actor: Actor, input: Details & { bookingId: unknown }): Promise<void> {
  const bookingId = readId(input.bookingId, 'a trip');
  const details = readDetails(input);
  await change(async (tx) => {
    const trip = await lockTrip(tx, actor, bookingId);
    requireFittingPassport(trip, details);
    const listed = await tx.$count(travelers, eq(travelers.bookingId, bookingId));
    if (listed >= trip.people) throw new Refusal('Everybody on this booking is listed already.');
    await tx.insert(travelers).values({ bookingId, ...details });
    record(tx, actor, { action: 'Add traveler', subject: 'Bookings', subjectId: bookingId, summary: `Booking ${bookingId}: ${details.name}` });
  });
}

// The audit trail says which details changed, and not what they are.
export async function editTraveler(actor: Actor, input: Details & { travelerId: unknown }): Promise<void> {
  const id = readId(input.travelerId, 'a traveler');
  const details = readDetails(input);
  await change(async (tx) => {
    const { trip, traveler } = await lockTraveler(tx, actor, id);
    requireFittingPassport(trip, details);
    const changed = (Object.keys(details) as (keyof typeof details)[]).filter((key) => details[key] !== traveler[key]);
    if (changed.length === 0) return;
    await tx.update(travelers).set(details).where(eq(travelers.id, id));
    // A document is checked against these details, so it has to be checked again. It also gets a new number, which refuses
    // the answer of somebody who still looks at the old details.
    if (changed.some((key) => key !== 'needs' && key !== 'emergencyContact')) {
      await tx.execute(sql`UPDATE ${documents} SET id = DEFAULT, status = 'pending' WHERE traveler_id = ${id} AND status <> 'rejected'`);
    }
    record(tx, actor, {
      action: 'Edit traveler',
      subject: 'Bookings',
      subjectId: trip.id,
      summary: `Booking ${trip.id}: ${details.name}`,
      after: { changed: changed.join(', ') },
    });
  });
}

export async function removeTraveler(actor: Actor, input: { travelerId: unknown }): Promise<void> {
  const id = readId(input.travelerId, 'a traveler');
  await change(async (tx) => {
    const { trip, traveler } = await lockTraveler(tx, actor, id);
    const removed = await tx.delete(documents).where(eq(documents.travelerId, id)).returning();
    await tx.delete(travelers).where(eq(travelers.id, id));
    record(tx, actor, { action: 'Remove traveler', subject: 'Bookings', subjectId: trip.id, summary: `Booking ${trip.id}: ${traveler.name}` });
    for (const { fileKey } of removed) await dropFile(tx, fileKey);
  });
}

// A new file takes the place of one that is waiting or was rejected. The old file is deleted.
export async function sendDocument(actor: Actor, input: { travelerId: unknown; kind: unknown; file: unknown }): Promise<void> {
  const travelerId = readId(input.travelerId, 'a traveler');
  const kind = readChoice(input.kind, DOCUMENTS, 'kind', 'document');
  const upload = readUpload(input.file, 'file');
  await storeFile(upload, async (tx, fileKey) => {
    const { trip, traveler } = await lockTraveler(tx, actor, travelerId);
    if (!trip.service.documents.includes(kind)) throw new Refusal('This trip does not need this document.', 'kind');
    const own = and(eq(documents.travelerId, travelerId), eq(documents.kind, kind));
    const [before] = await tx.select().from(documents).where(own).for('update');
    if (before?.status === 'verified') throw new Refusal('This document is already verified.');
    await tx.delete(documents).where(own);
    await tx.insert(documents).values({ travelerId, kind, fileKey });
    record(tx, actor, {
      action: 'Send travel document',
      subject: 'Bookings',
      subjectId: trip.id,
      summary: `Booking ${trip.id}: the ${kind} of ${traveler.name}`,
    });
    if (before) await dropFile(tx, before.fileKey);
  });
}

export async function checkDocument(actor: Actor, input: { documentId: unknown; decision: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'travelers.check');
  const id = readId(input.documentId, 'a document');
  const status = readChoice(input.decision, ['verified', 'rejected'], 'decision', 'answer');
  const reason = optional(input.reason, (value) => readText(value, 'reason', 'reason', 300));
  if (status === 'rejected' && !reason) throw new Refusal('Say what is wrong, so the customer can send it again.', 'reason');
  const gone = 'This document was already checked or replaced.';
  await change(async (tx) => {
    const [found] = await tx.select().from(documents).innerJoin(travelers, eq(travelers.id, documents.travelerId)).where(eq(documents.id, id));
    if (!found) throw new Refusal(gone);
    const { travelers: traveler } = found;
    await tripFor(tx, actor, traveler.bookingId);
    // Nobody could send a rejected document again for a trip that is over or cancelled.
    requireActive(await lockBooking(tx, traveler.bookingId));
    const [document] = await tx
      .update(documents)
      .set({ status, reason: status === 'rejected' ? reason : null })
      .where(and(eq(documents.id, id), eq(documents.status, 'pending')))
      .returning();
    if (!document) throw new Refusal(gone);
    record(tx, actor, {
      action: status === 'verified' ? 'Verify travel document' : 'Reject travel document',
      subject: 'Bookings',
      subjectId: traveler.bookingId,
      summary: `Booking ${traveler.bookingId}: the ${document.kind} of ${traveler.name}`,
      after: status === 'rejected' ? { reason } : {},
    });
    if (status === 'rejected') await announce(tx, actor, 'document rejected', { bookingId: traveler.bookingId, traveler: traveler.name, kind: document.kind });
  });
}
