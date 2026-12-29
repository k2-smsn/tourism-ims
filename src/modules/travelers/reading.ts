import { asc, eq, inArray } from 'drizzle-orm';
import { requireOneOf, requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { bookingsByIds, bookingsOfDepartures, type BookingView } from '@/modules/bookings';
import { departureIdsOfGuide } from '@/modules/departures';
import { ordersOfBookings } from '@/modules/orders';
import { change, database, type Queries } from '@/platform/database';
import { openFile, type StoredFile } from '@/platform/files';
import { readId } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { documents, travelers, type TravelDocument, type Traveler } from './tables';

export interface TravelerView extends Traveler {
  documents: TravelDocument[];
}

// Finds the trip for somebody who may see its travelers. This is the customer, or the member of travel staff who works
// on it. As long as nobody does, it can be any of them. Every function that takes a trip or a traveler asks here.
export async function tripFor(from: Queries, actor: Actor, bookingId: number): Promise<BookingView> {
  requireOneOf(actor, 'trips.own', 'travelers.check');
  const booking = (await bookingsByIds(from, [bookingId])).get(bookingId);
  if (actor.permissions.has('trips.own')) {
    if (booking?.customer.accountId !== actor.accountId) throw new Refusal('That trip does not exist.');
    return booking;
  }
  if (!booking) throw new Refusal('That trip does not exist.');
  const order = (await ordersOfBookings(from, [bookingId])).get(bookingId);
  if (order?.assignedTo && order.assignedTo !== actor.accountId) throw new Refusal(`Only ${order.person} works on this trip.`);
  return booking;
}

async function withDocuments(from: Queries, rows: Traveler[]): Promise<TravelerView[]> {
  if (rows.length === 0) return [];
  const all = await from.select().from(documents).where(inArray(documents.travelerId, rows.map((row) => row.id))).orderBy(asc(documents.id));
  const owned = Map.groupBy(all, (one) => one.travelerId);
  return rows.map((row) => ({ ...row, documents: (owned.get(row.id) ?? []).map(({ fileKey: _, ...document }) => document) }));
}

export async function listTravelers(actor: Actor, bookingId: unknown): Promise<TravelerView[]> {
  const booking = await tripFor(database(), actor, readId(bookingId, 'a trip'));
  return (await travelersOfBookings(database(), [booking.id])).get(booking.id) ?? [];
}

// Opens the file of a document. Every time is recorded.
export async function openDocument(actor: Actor, documentId: unknown): Promise<StoredFile> {
  const id = readId(documentId, 'a document');
  const fileKey = await change(async (tx) => {
    const [found] = await tx.select().from(documents).innerJoin(travelers, eq(travelers.id, documents.travelerId)).where(eq(documents.id, id));
    if (!found) throw new Refusal('That document does not exist.');
    await tripFor(tx, actor, found.travelers.bookingId);
    record(tx, actor, {
      action: 'Open travel document',
      subject: 'Bookings',
      subjectId: found.travelers.bookingId,
      summary: `The ${found.traveler_documents.kind} of ${found.travelers.name} was opened`,
    });
    return found.traveler_documents.fileKey;
  });
  return openFile(fileKey);
}

// What a guide needs to know about the people on the road, and nothing more.
export interface GroupMember {
  id: number;
  name: string;
  needs: string | null;
  // Null when the trip was over long ago.
  emergencyContact: string | null;
  customer: string;
}

export async function listGroup(actor: Actor, departureId: unknown): Promise<GroupMember[]> {
  requirePermission(actor, 'departures.guide');
  const id = readId(departureId, 'a departure');
  if (!(await departureIdsOfGuide(database(), actor.accountId)).includes(id)) throw new Refusal('This is not one of your departures.');
  const trips = await bookingsOfDepartures(database(), [id]);
  const all = await travelersOfBookings(database(), trips.map((trip) => trip.id));
  return trips.flatMap((trip) =>
    (all.get(trip.id) ?? []).map(({ id: travelerId, name, needs, emergencyContact }) => ({
      id: travelerId, name, needs, emergencyContact, customer: trip.customer.name,
    })),
  );
}

// WHAT OTHER MODULES MAY ASK

// The key of every file that a document points to.
export async function filesOfTravelers(from: Queries): Promise<string[]> {
  return (await from.select({ fileKey: documents.fileKey }).from(documents)).map(({ fileKey }) => fileKey);
}

export async function travelersOfBookings(from: Queries, bookingIds: number[]): Promise<Map<number, TravelerView[]>> {
  if (bookingIds.length === 0) return new Map();
  const rows = await from.select().from(travelers).where(inArray(travelers.bookingId, bookingIds)).orderBy(asc(travelers.id));
  return Map.groupBy(await withDocuments(from, rows), (row) => row.bookingId);
}
