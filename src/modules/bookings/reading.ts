import { and, asc, count, desc, eq, exists, gte, inArray, lt, lte, or, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { requirePermission, type Actor } from '@/modules/access';
import { balancesOf, type Balance } from '@/modules/billing';
import { servicesByIds, type Service } from '@/modules/catalog';
import { customerOf, customersByIds, ofCustomerNamed, type Customer } from '@/modules/customers';
import { endOf, startOf, today, type Day } from '@/platform/clock';
import { database, type Queries } from '@/platform/database';
import { readId } from '@/platform/input';
import { pageOf, type Pages } from '@/platform/lists';
import { ACTIVE_STATUSES, BOOKING_STATUSES, bookings, requests, type Booking, type ChangeRequest } from './tables';

export interface BookingView extends Booking {
  service: Service;
  customer: Customer;
  balance: Balance;
}

export async function withDetails(from: Queries, rows: Booking[]): Promise<BookingView[]> {
  const services = await servicesByIds(from, rows.map((row) => row.serviceId));
  const customers = await customersByIds(from, rows.map((row) => row.customerId));
  const balances = await balancesOf(from, rows.map((row) => row.invoiceId));
  return rows.flatMap((row) => {
    const [service, customer, balance] = [services.get(row.serviceId), customers.get(row.customerId), balances.get(row.invoiceId)];
    return service && customer && balance ? [{ ...row, service, customer, balance }] : [];
  });
}

const requestsOf = (from: Queries, bookingId: number) =>
  from.select().from(requests).where(eq(requests.bookingId, bookingId)).orderBy(desc(requests.id));

// STAFF

export async function listBookings(
  actor: Actor,
  filter: { search?: string; status?: string; page?: number },
): Promise<Pages & { bookings: BookingView[] }> {
  requirePermission(actor, 'bookings.view');
  const from = database();
  const conditions: (SQL | undefined)[] = [];
  if (filter.status === 'requests') {
    conditions.push(exists(from.select().from(requests).where(and(eq(requests.bookingId, bookings.id), eq(requests.status, 'pending')))));
  } else if (filter.status) {
    conditions.push(inArray(bookings.status, BOOKING_STATUSES.filter((status) => status === filter.status)));
  }
  if (filter.search) {
    const number = /^\d{1,9}$/.test(filter.search.trim()) ? Number(filter.search) : 0;
    conditions.push(or(eq(bookings.id, number), ofCustomerNamed(from, bookings.customerId, filter.search)));
  }
  const where = and(...conditions);
  const [found] = await from.select({ total: count() }).from(bookings).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await from.select().from(bookings).where(where).orderBy(desc(bookings.id)).limit(limit).offset(offset);
  return { ...place, bookings: await withDetails(from, rows) };
}

export async function findBooking(actor: Actor, bookingId: unknown): Promise<{ booking: BookingView; requests: ChangeRequest[] } | null> {
  requirePermission(actor, 'bookings.view');
  const id = readId(bookingId, 'a booking');
  const [booking] = await withDetails(database(), await database().select().from(bookings).where(eq(bookings.id, id)));
  return booking ? { booking, requests: await requestsOf(database(), id) } : null;
}

// CUSTOMERS

export async function listOwnTrips(actor: Actor): Promise<BookingView[]> {
  requirePermission(actor, 'trips.own');
  const customer = await customerOf(database(), actor);
  const rows = await database().select().from(bookings).where(eq(bookings.customerId, customer.id)).orderBy(asc(bookings.startsOn));
  return withDetails(database(), rows);
}

// Somebody else's trip looks the same as one that does not exist.
export async function findOwnTrip(actor: Actor, bookingId: unknown): Promise<{ booking: BookingView; requests: ChangeRequest[] } | null> {
  requirePermission(actor, 'trips.own');
  const id = readId(bookingId, 'a trip');
  const customer = await customerOf(database(), actor);
  const rows = await database().select().from(bookings).where(and(eq(bookings.id, id), eq(bookings.customerId, customer.id)));
  const [booking] = await withDetails(database(), rows);
  return booking ? { booking, requests: await requestsOf(database(), id) } : null;
}

// WHAT OTHER MODULES MAY ASK

export async function bookingsByIds(from: Queries, ids: number[]): Promise<Map<number, BookingView>> {
  if (ids.length === 0) return new Map();
  const views = await withDetails(from, await from.select().from(bookings).where(inArray(bookings.id, ids)));
  return new Map(views.map((view) => [view.id, view]));
}

// Trips that are not over yet, the next one first.
export async function comingBookings(from: Queries): Promise<BookingView[]> {
  const rows = await from
    .select()
    .from(bookings)
    .where(and(inArray(bookings.status, ACTIVE_STATUSES), gte(bookings.endsOn, today())))
    .orderBy(asc(bookings.startsOn), asc(bookings.id));
  return withDetails(from, rows);
}

export async function bookingsOfDepartures(from: Queries, departureIds: number[]): Promise<BookingView[]> {
  if (departureIds.length === 0) return [];
  const rows = await from
    .select()
    .from(bookings)
    .where(and(inArray(bookings.departureId, departureIds), inArray(bookings.status, ['confirmed', 'completed'])))
    .orderBy(asc(bookings.id));
  return withDetails(from, rows);
}

export async function waitingRequests(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(requests).where(eq(requests.status, 'pending'));
  return found?.total ?? 0;
}

// Says in a query that a record belongs to a trip that was over on a day, or cancelled by then.
export function ofTripOverBy(from: Queries, bookingId: AnyPgColumn, day: Day): SQL {
  const over = or(lte(bookings.endsOn, day), lt(bookings.cancelledAt, endOf(day)));
  return inArray(bookingId, from.select({ id: bookings.id }).from(bookings).where(over));
}

// The trip that an invoice pays for.
export async function bookingOfInvoice(from: Queries, invoiceId: number): Promise<BookingView | undefined> {
  return (await withDetails(from, await from.select().from(bookings).where(eq(bookings.invoiceId, invoiceId))))[0];
}

export async function bookingsMadeBetween(from: Queries, first: Day, last: Day): Promise<BookingView[]> {
  const made = and(gte(bookings.createdAt, startOf(first)), lt(bookings.createdAt, endOf(last)));
  return withDetails(from, await from.select().from(bookings).where(made));
}
