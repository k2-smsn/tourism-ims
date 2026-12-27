import type { Person } from '@/modules/audit';
import { bookingOfInvoice, bookingsByIds, bookingsOfDepartures, type BookingView } from '@/modules/bookings';
import { servicesByIds } from '@/modules/catalog';
import { customersByIds } from '@/modules/customers';
import { departuresByIds } from '@/modules/departures';
import type { Events } from '@/modules/events';
import { ordersOfBookings } from '@/modules/orders';
import type { Change } from '@/platform/database';
import { showMoney } from '@/platform/money';
import { showDate, showDates, showHour } from '@/platform/words';
import { tellCustomer, tellStaff, type Message } from './sending';

// WHO HEARS ABOUT WHAT
// Nobody gets a message about something they did themselves.

const isSelf = (who: Person, accountId: number | null) => accountId !== null && accountId === who.accountId;

// People often leave out the last full stop.
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

async function tellTraveler(tx: Change, who: Person, booking: BookingView, message: Omit<Message, 'path'>): Promise<void> {
  if (isSelf(who, booking.customer.accountId)) return;
  await tellCustomer(tx, who, booking.customer, { ...message, path: `/my-trips/${booking.id}` }, booking.id);
}

async function tellWorker(tx: Change, who: Person, booking: BookingView, message: Omit<Message, 'path'>): Promise<void> {
  const worker = (await ordersOfBookings(tx, [booking.id])).get(booking.id)?.assignedTo;
  if (!worker || worker === who.accountId) return;
  await tellStaff(tx, [worker], { ...message, path: `/staff/bookings?id=${booking.id}` });
}

async function bookingWith(tx: Change, id: number): Promise<BookingView> {
  const booking = (await bookingsByIds(tx, [id])).get(id);
  if (!booking) throw new Error(`Booking ${id} is missing.`);
  return booking;
}

async function tellPayer(tx: Change, who: Person, invoiceId: number, write: (trip: string) => Omit<Message, 'path'>): Promise<void> {
  const booking = await bookingOfInvoice(tx, invoiceId);
  if (booking) await tellTraveler(tx, who, booking, write(booking.service.name));
}

const visitWords = { confirmed: 'is confirmed', moved: 'has a new time', cancelled: 'was cancelled' };
const documentWords = { id: 'ID', passport: 'passport', visa: 'visa' };

type Writers = { [Name in keyof Events]?: (tx: Change, who: Person, event: Events[Name]) => Promise<void> };

const writers = {
  'booking confirmed': async (tx, who, { bookingId }) => {
    const booking = await bookingWith(tx, bookingId);
    await tellTraveler(tx, who, booking, {
      title: `Your trip is confirmed: ${booking.service.name}`,
      text: `You travel ${showDates(booking.startsOn, booking.endsOn)}. Your trip page says what is left to do before you leave.`,
    });
  },
  'booking moved': async (tx, who, { bookingId, from }) => {
    const booking = await bookingWith(tx, bookingId);
    const text = `The new dates are ${showDates(booking.startsOn, booking.endsOn)}. It was planned from ${showDate(from)}.`;
    await tellTraveler(tx, who, booking, { title: `Your trip has new dates: ${booking.service.name}`, text });
    await tellWorker(tx, who, booking, { title: `New dates for ${booking.customer.name}, ${booking.service.name}`, text });
  },
  'booking cancelled': async (tx, who, { bookingId, reason }) => {
    const booking = await bookingWith(tx, bookingId);
    const { refunding } = booking.balance;
    const refund = refunding > 0 ? ` ${showMoney(refunding)} will be sent back to you.` : '';
    await tellTraveler(tx, who, booking, { title: `Your trip was cancelled: ${booking.service.name}`, text: `Reason: ${sentence(reason)}${refund}` });
    await tellWorker(tx, who, booking, { title: `Cancelled: ${booking.customer.name}, ${booking.service.name}`, text: `Reason: ${sentence(reason)} Tell the suppliers.` });
  },
  'request declined': async (tx, who, { bookingId, kind, answer }) => {
    const booking = await bookingWith(tx, bookingId);
    const title = `Your trip could not be ${kind === 'move' ? 'moved' : 'cancelled'}: ${booking.service.name}`;
    await tellTraveler(tx, who, booking, { title, text: answer });
  },
  'payment checked': async (tx, who, { invoiceId, amount, reason }) => {
    await tellPayer(tx, who, invoiceId, (trip) =>
      reason === null
        ? { title: `Your payment arrived: ${trip}`, text: `Thank you. We received ${showMoney(amount)}.` }
        : { title: `Your payment could not be verified: ${trip}`, text: `${showMoney(amount)}: ${sentence(reason)} Please check it and send it again.` },
    );
  },
  'price changed': async (tx, who, { invoiceId, label, amount }) => {
    await tellPayer(tx, who, invoiceId, (trip) => ({
      title: `The price of your trip changed: ${trip}`,
      text: `${label}: ${amount < 0 ? `${showMoney(-amount)} less` : `${showMoney(amount)} more`}.`,
    }));
  },
  'refund released': async (tx, who, { invoiceId, amount, reference }) => {
    await tellPayer(tx, who, invoiceId, (trip) => ({
      title: `Your refund was sent: ${trip}`,
      text: `${showMoney(amount)} is on its way. The reference of the transfer is ${reference}.`,
    }));
  },
  'document rejected': async (tx, who, { bookingId, traveler, kind }) => {
    // The reason can hold private details, so it stays on the page and out of the email.
    await tellTraveler(tx, who, await bookingWith(tx, bookingId), {
      title: 'A travel document has to be sent again',
      text: `It is the ${documentWords[kind]} of ${traveler}. Your trip page says what is wrong with it.`,
    });
  },
  'quotation answered': async (tx, who, { quotationId, customerId, serviceId, amount, reason }) => {
    const customer = (await customersByIds(tx, [customerId])).get(customerId);
    const service = (await servicesByIds(tx, [serviceId])).get(serviceId);
    if (!customer || !service || isSelf(who, customer.accountId)) return;
    await tellCustomer(tx, who, customer, {
      path: `/my-trips/quotations/${quotationId}`,
      ...(amount === null
        ? { title: `No price for ${service.name}`, text: reason ?? '' }
        : { title: `Your price is ready: ${service.name}`, text: `The trip costs ${showMoney(amount)}. The price is valid for seven days.` }),
    });
  },
  'appointment changed': async (tx, who, { customerId, staffId, day, hour, change, reason }) => {
    const customer = (await customersByIds(tx, [customerId])).get(customerId);
    if (!customer) return;
    const when = `${showDate(day)} at ${showHour(hour)}`;
        const text = change === 'cancelled' ? `It was planned for ${when}.${reason ? ` Reason: ${reason}` : ''}` : `Come to the office on ${when}.`;
    if (change !== 'taken over' && !isSelf(who, customer.accountId)) {
      await tellCustomer(tx, who, customer, { title: `Your visit ${visitWords[change]}`, text, path: '/appointments' });
    }
    if (staffId !== null && staffId !== who.accountId) {
      await tellStaff(tx, [staffId], {
        title: change === 'cancelled' ? `${customer.name} does not come` : `Somebody else receives ${customer.name}`,
        text: `The visit ${change === 'cancelled' ? 'was planned for' : 'is on'} ${when}.`,
        path: '/staff/appointments',
      });
    }
  },
  'group informed': async (tx, who, { departureId, author, text }) => {
    for (const booking of await bookingsOfDepartures(tx, [departureId])) {
      if (booking.status === 'confirmed') await tellTraveler(tx, who, booking, { title: `${author} wrote to your group: ${booking.service.name}`, text });
    }
  },
  'departure cancelled': async (tx, who, { departureId, reason }) => {
    const departure = (await departuresByIds(tx, [departureId])).get(departureId);
    if (!departure?.guideId || departure.guideId === who.accountId) return;
    await tellStaff(tx, [departure.guideId], {
      title: 'A tour you guide was cancelled',
      text: `It was planned ${showDates(departure.startsOn, departure.endsOn)}. Reason: ${reason}`,
      path: '/staff/guide',
    });
  },
  'guide assigned': async (tx, _, { departureId, accountId }) => {
    const departure = (await departuresByIds(tx, [departureId])).get(departureId);
    const service = departure && (await servicesByIds(tx, [departure.serviceId])).get(departure.serviceId);
    if (!service) return;
    const text = `You guide the group ${showDates(departure.startsOn, departure.endsOn)}.`;
    await tellStaff(tx, [accountId], { title: `A tour for you: ${service.name}`, text, path: '/staff/guide' });
  },
  'order assigned': async (tx, _, { orderId, bookingId, accountId }) => {
    const booking = await bookingWith(tx, bookingId);
    await tellStaff(tx, [accountId], {
      title: `A trip to prepare: ${booking.service.name}`,
      text: `${booking.customer.name} travels ${showDates(booking.startsOn, booking.endsOn)}.`,
      path: `/staff/orders?id=${orderId}`,
    });
  },
  'leave answered': async (tx, _, { accountId, from, to, approved, answer }) => {
    const title = approved ? 'Your leave was approved' : 'Your leave was not approved';
    await tellStaff(tx, [accountId], { title, text: `${showDates(from, to)}.${answer ? ` ${answer}` : ''}`, path: '/staff/leave' });
  },
} satisfies Writers;

// Gives the listener that writes the messages for one kind of event.
export function tellAbout<Name extends keyof typeof writers>(name: Name): (tx: Change, who: Person, event: Events[Name]) => Promise<void> {
  return writers[name] as (tx: Change, who: Person, event: Events[Name]) => Promise<void>;
}
