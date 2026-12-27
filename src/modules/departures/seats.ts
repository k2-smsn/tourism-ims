import { and, asc, eq, gt, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import { today, type Day } from '@/platform/clock';
import { database, type Change, type Queries } from '@/platform/database';
import { Refusal } from '@/platform/refusal';
import { lockDeparture } from './planning';
import { departures, type Departure } from './tables';

// What visitors see: days that can still be booked. A full departure is shown too, with no seats left.
export async function bookableDepartures(serviceId: number): Promise<Pick<Departure, 'id' | 'startsOn' | 'endsOn' | 'seats' | 'seatsTaken'>[]> {
  return database()
    .select({ id: departures.id, startsOn: departures.startsOn, endsOn: departures.endsOn, seats: departures.seats, seatsTaken: departures.seatsTaken })
    .from(departures)
    .where(and(eq(departures.serviceId, serviceId), eq(departures.status, 'open'), gt(departures.startsOn, today())))
    .orderBy(asc(departures.startsOn));
}

// WHAT OTHER MODULES MAY ASK

export async function departuresByIds(from: Queries, ids: (number | null)[]): Promise<Map<number, Departure>> {
  const known = ids.filter((id) => id !== null);
  if (known.length === 0) return new Map();
  const rows = await from.select().from(departures).where(inArray(departures.id, known));
  return new Map(rows.map((row) => [row.id, row]));
}

// Departures that leave in a period, without the cancelled ones.
export async function departuresBetween(from: Queries, first: Day, last: Day): Promise<Departure[]> {
  const leaving = and(gte(departures.startsOn, first), lte(departures.startsOn, last), ne(departures.status, 'cancelled'));
  return from.select().from(departures).where(leaving);
}

// The numbers of the departures that a guide leads.
export async function departureIdsOfGuide(from: Queries, accountId: number): Promise<number[]> {
  const rows = await from.select({ id: departures.id }).from(departures).where(eq(departures.guideId, accountId));
  return rows.map((row) => row.id);
}

// Takes seats for a booking. The departure is held until the booking is saved, so the last seat goes to one person.
export async function takeSeats(tx: Change, departureId: number, people: number): Promise<Departure> {
  const departure = await lockDeparture(tx, departureId);
  if (departure.status !== 'open' || departure.startsOn <= today()) throw new Refusal('This departure cannot be booked any more.', 'departureId');
  const left = departure.seats - departure.seatsTaken;
  if (people > left) throw new Refusal(left === 0 ? 'This departure is full.' : `Only ${left} seats are left on this departure.`, 'people');
  await tx.update(departures).set({ seatsTaken: departure.seatsTaken + people }).where(eq(departures.id, departureId));
  return departure;
}

export async function releaseSeats(tx: Change, departureId: number, people: number): Promise<void> {
  await tx.update(departures).set({ seatsTaken: sql`${departures.seatsTaken} - ${people}` }).where(eq(departures.id, departureId));
}
