import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { balanceOf } from '@/modules/billing';
import { serviceById, type Service } from '@/modules/catalog';
import { customerOf } from '@/modules/customers';
import { departuresByIds } from '@/modules/departures';
import { change, isDuplicate, type Change, type Queries } from '@/platform/database';
import { optional, readChoice, readId, readLines, readText, readWhole } from '@/platform/input';
import { showMoney } from '@/platform/money';
import { Refusal } from '@/platform/refusal';
import { cancel, createBooking, lockBooking, nameOf, readNewDay, requireActive, requireNothingWaiting, type NewDay } from './steps';
import { requests, type Booking } from './tables';

// WHAT CUSTOMERS DO

export interface Wishes extends NewDay {
  serviceId: unknown;
  // The price for one person that was on the page, in centavos.
  price: unknown;
  people: unknown;
  note: unknown;
}

// Reads what was asked for and finds its price. A service on request is priced by a quotation instead.
export async function readWishes(from: Queries, input: Wishes) {
  const service: Service = await serviceById(from, readId(input.serviceId, 'a trip'));
  if (!service.published) throw new Refusal('That trip cannot be booked now.');
  if (service.price === null) throw new Refusal('This trip needs a quotation first.');
  // Nobody agrees to a price that they never saw.
  if (input.price !== String(service.price)) {
    throw new Refusal(`This trip now costs ${showMoney(service.price)} for each person. Open this page again before you book.`);
  }
  const people = readWhole(input.people, 'people', 'number of people', 1, 50);
  const note = optional(input.note, (value) => readLines(value, 'note', 'note', 1000));
  return { service, people, note, amount: service.price * people, ...readNewDay(service, input) };
}

export async function bookTrip(actor: Actor, input: Wishes): Promise<number> {
  requirePermission(actor, 'trips.own');
  return change(async (tx) => {
    const customer = await customerOf(tx, actor);
    return createBooking(tx, actor, { customerId: customer.id, ...(await readWishes(tx, input)) });
  });
}

async function lockOwn(tx: Change, actor: Actor, id: number): Promise<Booking> {
  const customer = await customerOf(tx, actor);
  const booking = await lockBooking(tx, id);
  if (booking.customerId !== customer.id) throw new Refusal('That booking does not exist.');
  requireActive(booking);
  return booking;
}

// A trip without any payment is cancelled at once. After a payment, staff answer a request.
export async function cancelOwnTrip(actor: Actor, input: { bookingId: unknown }): Promise<void> {
  requirePermission(actor, 'trips.own');
  const id = readId(input.bookingId, 'a trip');
  await change(async (tx) => {
    const booking = await lockOwn(tx, actor, id);
    await requireNothingWaiting(tx, booking);
    const { paid } = await balanceOf(tx, booking.invoiceId);
    if (paid > 0 || booking.status !== 'pending') throw new Refusal('This trip is confirmed or paid. Send a request to cancel it.');
    await cancel(tx, actor, booking, { refundPercent: 100, reason: 'The customer cancelled before paying' });
  });
}

export async function requestChange(actor: Actor, input: NewDay & { bookingId: unknown; kind: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'trips.own');
  const id = readId(input.bookingId, 'a trip');
  const kind = readChoice(input.kind, ['move', 'cancel'], 'kind', 'change');
  const reason = readText(input.reason, 'reason', 'reason', 300);
  try {
    await change(async (tx) => {
      const booking = await lockOwn(tx, actor, id);
      const wanted = kind === 'move' ? await wantedDay(tx, booking, input) : { departureId: null, startsOn: null };
      await tx.insert(requests).values({ bookingId: id, kind, reason, ...wanted });
      record(tx, actor, {
        action: kind === 'move' ? 'Ask to move' : 'Ask to cancel',
        subject: 'Bookings',
        subjectId: id,
        summary: `${await nameOf(tx, booking)}: ${reason}`,
      });
    });
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('A request for this trip is already waiting for an answer.');
    throw error;
  }
}

// Finds the day somebody asks for. Whether it still has seats is decided when staff answer.
async function wantedDay(tx: Change, booking: Booking, input: NewDay) {
  const { departureId, startsOn } = readNewDay(await serviceById(tx, booking.serviceId), input);
  if (!departureId) return { departureId, startsOn };
  const departure = (await departuresByIds(tx, [departureId])).get(departureId);
  if (departure?.serviceId !== booking.serviceId) throw new Refusal('Choose a departure of the same tour.', 'departureId');
  return { departureId, startsOn: departure.startsOn };
}
