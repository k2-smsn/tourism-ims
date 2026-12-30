import { and, eq } from 'drizzle-orm';
import { record, type Person } from '@/modules/audit';
import { addFee, balanceOf, cancelInvoice, lockInvoice, moveInvoice, openInvoice } from '@/modules/billing';
import { serviceById, type Service } from '@/modules/catalog';
import { lockCustomer } from '@/modules/customers';
import { lockDeparture, releaseSeats, takeSeats } from '@/modules/departures';
import { announce } from '@/modules/events';
import { readSettings } from '@/modules/settings';
import { addDays, clock, dayOf, daysBetween, hoursFromNow, today, type Day } from '@/platform/clock';
import type { Change, Queries } from '@/platform/database';
import { readComingDay, readId } from '@/platform/input';
import type { Centavos } from '@/platform/money';
import { Refusal } from '@/platform/refusal';
import { plural, showDate } from '@/platform/words';
import { bookings, isActive, requests, type Booking } from './tables';

// THE STEPS OF A BOOKING
// Everybody who may do a step uses the same function, so a rule is the same for customers, staff and jobs. The order of
// holding records is always the customer, the departure, the invoice and then the booking.

const MOST_UNPAID = 3;

export const nameOf = async (from: Queries, booking: Pick<Booking, 'id' | 'serviceId'>) =>
  `Booking ${booking.id}, ${(await serviceById(from, booking.serviceId)).name}`;

const titleOf = (service: Service, startsOn: Day, people: number) =>
  `${service.name}, ${showDate(startsOn)}, ${plural(people, 'person', 'people')}`;

export interface NewBooking {
  customerId: number;
  service: Service;
  // One of the two: a departure for a scheduled tour, or a first day for everything else.
  departureId: number | null;
  startsOn: Day | null;
  endsOn?: Day;
  people: number;
  amount: Centavos;
  note: string | null;
}

export async function createBooking(tx: Change, who: Person, input: NewBooking): Promise<number> {
  const { service, people, amount, note } = input;
  const customer = await lockCustomer(tx, input.customerId);
  const unpaid = await tx.$count(bookings, and(eq(bookings.customerId, customer.id), eq(bookings.status, 'pending')));
  if (unpaid >= MOST_UNPAID) {
    throw new Refusal(`${MOST_UNPAID} bookings are still waiting for their first payment. Pay or cancel one of them first.`);
  }
  const { startsOn, endsOn } = await placeOf(tx, service, input);
  const heldUntil = hoursFromNow((await readSettings(tx)).holdHours);
  const invoiceId = await openInvoice(tx, who, {
    customerId: customer.id,
    title: titleOf(service, startsOn, people),
    label: `${service.name} for ${people}`,
    amount,
    downPaymentPercent: service.downPaymentPercent,
    firstDueOn: dayOf(heldUntil),
    startsOn,
  });
  const [booking] = await tx
    .insert(bookings)
    .values({ customerId: customer.id, serviceId: service.id, departureId: input.departureId, invoiceId, startsOn, endsOn, people, heldUntil, note })
    .returning();
  if (!booking) throw new Error('The booking was not saved.');
  record(tx, who, {
    action: 'Book trip',
    subject: 'Bookings',
    subjectId: booking.id,
    summary: `${await nameOf(tx, booking)}, for ${customer.name}`,
  });
  return booking.id;
}

// Takes the seats of a scheduled tour, or works out the days of any other trip.
async function placeOf(tx: Change, service: Service, input: Pick<NewBooking, 'departureId' | 'startsOn' | 'endsOn' | 'people'>) {
  if (service.kind === 'scheduled') {
    if (!input.departureId) throw new Error('A scheduled tour needs a departure.');
    const departure = await takeSeats(tx, input.departureId, input.people);
    if (departure.serviceId !== service.id) throw new Refusal('This departure belongs to another tour.', 'departureId');
    return departure;
  }
  if (!input.startsOn || input.startsOn <= today()) throw new Refusal('Choose a day from tomorrow on.', 'startsOn');
  return { startsOn: input.startsOn, endsOn: input.endsOn ?? addDays(input.startsOn, service.days - 1) };
}

// Holds a booking with everything that belongs to it. A move also holds the departure it goes to.
export async function lockBooking(tx: Change, id: number, nextDepartureId: number | null = null): Promise<Booking> {
  const [found] = await tx.select().from(bookings).where(eq(bookings.id, id));
  if (!found) throw new Refusal('That booking does not exist.');
  const departureIds = [found.departureId, nextDepartureId].filter((one) => one !== null).sort((one, other) => one - other);
  for (const departureId of departureIds) await lockDeparture(tx, departureId);
  await lockInvoice(tx, found.invoiceId);
  const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for('update');
  if (booking?.departureId !== found.departureId) throw new Refusal('This trip was just moved. Please look at it again.');
  return booking;
}

export function requireActive(booking: Booking): void {
  if (!isActive(booking)) throw new Refusal(`This booking is ${booking.status}.`);
}

// A request that still waits when a booking ends has nothing left to change. The customer reads the answer.
export async function closeRequests(tx: Change, bookingId: number, answer: string): Promise<void> {
  await tx.update(requests).set({ status: 'rejected', answer }).where(and(eq(requests.bookingId, bookingId), eq(requests.status, 'pending')));
}

export async function confirm(tx: Change, who: Person, booking: Booking, reason: string): Promise<void> {
  await tx.update(bookings).set({ status: 'confirmed' }).where(eq(bookings.id, booking.id));
  record(tx, who, {
    action: 'Confirm booking',
    subject: 'Bookings',
    subjectId: booking.id,
    summary: `${await nameOf(tx, booking)}: ${reason}`,
    before: { status: booking.status },
    after: { status: 'confirmed' },
  });
  await announce(tx, who, 'booking confirmed', { bookingId: booking.id });
}

// How many days before travel a customer still gets all of the money back, and half of it.
export const FULL_REFUND_DAYS = 30;
export const HALF_REFUND_DAYS = 15;

// How much goes back when a customer cancels, in percent of what was paid.
export function refundShare(startsOn: Day): number {
  const days = daysBetween(today(), startsOn);
  return days >= FULL_REFUND_DAYS ? 100 : days >= HALF_REFUND_DAYS ? 50 : 0;
}

export async function cancel(tx: Change, who: Person, booking: Booking, input: { refundPercent: number; reason: string }): Promise<void> {
  const { refundPercent, reason } = input;
  await tx.update(bookings).set({ status: 'cancelled', cancelReason: reason, cancelledAt: clock.now() }).where(eq(bookings.id, booking.id));
  await closeRequests(tx, booking.id, 'The trip was cancelled.');
  if (booking.departureId) await releaseSeats(tx, booking.departureId, booking.people);
  await cancelInvoice(tx, who, { invoiceId: booking.invoiceId, refundPercent, reason: 'the trip was cancelled' });
  record(tx, who, {
    action: 'Cancel booking',
    subject: 'Bookings',
    subjectId: booking.id,
    summary: `${await nameOf(tx, booking)}: ${reason}`,
    before: { status: booking.status },
    after: { status: 'cancelled' },
  });
  await announce(tx, who, 'booking cancelled', { bookingId: booking.id, reason });
}

export async function requireNothingWaiting(tx: Change, booking: Booking): Promise<void> {
  if ((await balanceOf(tx, booking.invoiceId)).waiting > 0) {
    throw new Refusal('A payment for this trip is being checked. Try again when it is done.');
  }
}

export interface NewDay {
  departureId: unknown;
  startsOn: unknown;
}

// Reads the new day of a trip: a departure for a scheduled tour, or a date for everything else.
export function readNewDay(service: Service, input: NewDay): { departureId: number | null; startsOn: Day | null } {
  return service.kind === 'scheduled'
    ? { departureId: readId(input.departureId, 'a departure'), startsOn: null }
    : { departureId: null, startsOn: readComingDay(input.startsOn, 'startsOn', 'first day') };
}

export async function move(
  tx: Change,
  who: Person,
  booking: Booking,
  { departureId, startsOn, withFee }: { departureId: number | null; startsOn: Day | null; withFee: boolean },
): Promise<void> {
  if (booking.startsOn <= today()) throw new Refusal('This trip has already started.');
  const service = await serviceById(tx, booking.serviceId);
  const length = daysBetween(booking.startsOn, booking.endsOn);
  if (departureId !== null && departureId === booking.departureId) throw new Refusal('The trip is already on this departure.', 'departureId');
  const place = await placeOf(tx, service, {
    departureId,
    startsOn,
    endsOn: startsOn ? addDays(startsOn, length) : undefined,
    people: booking.people,
  });
  if (place.startsOn === booking.startsOn) throw new Refusal('The trip already starts on this day.', 'startsOn');
  if (booking.departureId) await releaseSeats(tx, booking.departureId, booking.people);
  await tx
    .update(bookings)
    .set({ departureId, startsOn: place.startsOn, endsOn: place.endsOn, movedFrom: booking.startsOn })
    .where(eq(bookings.id, booking.id));
  await moveInvoice(tx, { invoiceId: booking.invoiceId, title: titleOf(service, place.startsOn, booking.people), startsOn: place.startsOn });
  if (withFee) await addFee(tx, who, { invoiceId: booking.invoiceId, label: 'Moving the trip', amount: (await readSettings(tx)).rescheduleFee });
  record(tx, who, {
    action: 'Move booking',
    subject: 'Bookings',
    subjectId: booking.id,
    summary: await nameOf(tx, booking),
    before: { startsOn: booking.startsOn },
    after: { startsOn: place.startsOn },
  });
  await announce(tx, who, 'booking moved', { bookingId: booking.id, from: booking.startsOn, to: place.startsOn });
}
