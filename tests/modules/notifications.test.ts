import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runJobs } from '@/jobs';
import type { Actor } from '@/modules/access';
import { addAppointment, askForAppointment, cancelAppointment, confirmAppointment, moveAppointment } from '@/modules/appointments';
import { addCharge, releaseRefund } from '@/modules/billing';
import { answerRequest, bookForCustomer, bookTrip, cancelBooking, cancelOwnTrip, confirmBooking, moveBooking, requestChange } from '@/modules/bookings';
import { releaseUnpaidBookings } from '@/modules/bookings/system';
import { addCustomer } from '@/modules/customers';
import { assignGuide, cancelDeparture, informGroup } from '@/modules/departures';
import { answerLeave, requestLeave } from '@/modules/employees';
import * as notifications from '@/modules/notifications';
import { listMessages, openMessage, readAllMessages, sendAnnouncement, whatWaits } from '@/modules/notifications';
import { remindCustomers, sendWaitingMails } from '@/modules/notifications/system';
import { assignOrder } from '@/modules/orders';
import { checkProof } from '@/modules/payment-proofs';
import { askForQuotation, declineQuotation, sendQuotation } from '@/modules/quotations';
import { addTraveler, checkDocument, listTravelers, sendDocument } from '@/modules/travelers';
import { attackActions, fitsText } from '../support/attacks';
import { accountant, addBooking, addOrder, addTour, addTrip, addWalkIn, comingDay, manager, pay, PHOTO, sendPayment, shownPrice, statusOf, type TestTrip } from '../support/shop';
import { addPerson, clearMails, daysLater, failFor, mails, one, outcomeOf, refusalOf, rows, whileChanging, type TestPerson } from '../support/world';

let desk: Promise<TestPerson> | undefined;
const staff = () => (desk ??= addPerson('travel_staff'));
const officeDay = (inDays: number): string => (new Date(comingDay(inDays)).getUTCDay() === 0 ? comingDay(inDays + 1) : comingDay(inDays));
const newest = async (table: string) => Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM ${sql.identifier(table)}`)).id);

// Runs some work, and gives the title of every new message with the person it is for.
async function heard(work: () => Promise<unknown>): Promise<[number | string, string][]> {
  const before = await rows<{ id: string }>(sql`SELECT coalesce(max(id), 0) AS id FROM notifications`);
  await work();
  const found = await rows<{ account_id: string | null; email: string; title: string }>(
    sql`SELECT account_id, email, title FROM notifications WHERE id > ${before[0]?.id} ORDER BY id`,
  );
  return found.map((row) => [row.account_id === null ? row.email : Number(row.account_id), row.title.replace(/Island days \d+/, 'TRIP')]);
}
const lastText = async () => (await one<{ text: string }>(sql`SELECT text FROM notifications ORDER BY id DESC LIMIT 1`)).text;

beforeEach(clearMails);

attackActions(
  'notifications',
  notifications,
  {
    sendAnnouncement: {
      run: sendAnnouncement,
      who: ['manager'],
      good: () => ({ audience: 'staff', title: 'The office moves', text: 'From Monday.\nOne street further.' }),
      changes: ['notifications'],
      accepts: { title: fitsText(120), text: fitsText(2000) },
    },
  },
  ['listMessages', 'openMessage', 'readAllMessages', 'tellAbout', 'whatWaits'],
);

describe('a customer hears', () => {
  it('about payments, the price and the trip', async () => {
    const trip = await addBooking();
    const { accountId } = trip.customer;
    const accounting = await accountant();
    const wrong = await sendPayment(trip, '6,000');
    expect(await heard(() => checkProof(accounting, { proofId: wrong, decision: 'rejected', reason: 'It is blurred' }))).toEqual([
      [accountId, 'Your payment could not be verified: TRIP'],
    ]);
    expect(await lastText()).toBe('PHP 6,000.00: It is blurred. Please check it and send it again.');
    expect(await heard(() => addCharge(accounting, { invoiceId: trip.invoiceId, kind: 'discount', label: 'Early bird', amount: '500' }))).toEqual([
      [accountId, 'The price of your trip changed: TRIP'],
    ]);
    expect(await lastText()).toBe('Early bird: PHP 500.00 less.');
    const right = await sendPayment(trip, '6,000');
    expect(await heard(() => checkProof(accounting, { proofId: right, decision: 'verified', reason: '' }))).toEqual([
      [accountId, 'Your trip is confirmed: TRIP'],
      [accountId, 'Your payment arrived: TRIP'],
    ]);
    const departureId = await addTour({ inDays: 80, serviceId: Number((await one<{ id: string }>(sql`SELECT service_id AS id FROM bookings WHERE id = ${trip.bookingId}`)).id) });
    expect(await heard(async () => moveBooking(await staff(), { bookingId: trip.bookingId, departureId, startsOn: '', fee: '' }))).toEqual([
      [accountId, 'Your trip has new dates: TRIP'],
    ]);
    expect(await heard(async () => cancelBooking(await staff(), { bookingId: trip.bookingId, by: 'agency', reason: 'The boat is broken' }))).toEqual([
      [accountId, 'Your trip was cancelled: TRIP'],
    ]);
    expect(await lastText()).toBe('Reason: The boat is broken. PHP 6,000.00 will be sent back to you.');
    const refundId = await newest('refunds');
    expect(await heard(() => releaseRefund(accounting, { refundId, reference: 'BANK 9' }))).toEqual([[accountId, 'Your refund was sent: TRIP']]);
  });

  it('about a request that was declined, and once about one that was accepted', async () => {
    const trip = await addBooking();
    await pay(trip, '6,000');
    const ask = () => requestChange(trip.customer, { bookingId: trip.bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Ill' });
    await ask();
    const no = { requestId: await newest('change_requests'), decision: 'rejected', answer: 'The boat is paid', fee: '' };
    expect(await heard(async () => answerRequest(await staff(), no))).toEqual([[trip.customer.accountId, 'Your trip could not be cancelled: TRIP']]);
    await ask();
    const yes = { requestId: await newest('change_requests'), decision: 'approved', answer: '', fee: '' };
    expect(await heard(async () => answerRequest(await staff(), yes))).toEqual([[trip.customer.accountId, 'Your trip was cancelled: TRIP']]);
  });

  it('about a price, or that there is none', async () => {
    const customer = await addPerson('customer');
    const serviceId = await addTrip('on_request');
    const ask = () => askForQuotation(customer, { serviceId, startsOn: comingDay(40), days: '3', people: '4', wishes: 'Calm water' });
    const [first, second] = [await ask(), await ask()];
    expect(await heard(async () => sendQuotation(await staff(), { quotationId: first, amount: '9,000', plan: 'Three days' }))).toEqual([
      [customer.accountId, 'Your price is ready: TRIP'],
    ]);
    expect(await heard(() => declineQuotation(customer, { quotationId: first, reason: '' }))).toEqual([]);
    expect(await refusalOf(async () => declineQuotation(await staff(), { quotationId: second, reason: '' }))).toMatch(/Say why/);
    expect(await heard(async () => declineQuotation(await staff(), { quotationId: second, reason: 'We are full' }))).toEqual([
      [customer.accountId, 'No price for TRIP'],
    ]);
  });

  it('about a document that has to be sent again, without the reason', async () => {
    const serviceId = await addTrip('scheduled', { documents: ['passport'] });
    const { customer, bookingId } = await addBooking({ departureId: await addTour({ serviceId }) });
    const traveler = { name: 'Lia Santos', birthdate: '1990-04-12', passportNumber: 'P1234567', passportExpiresOn: comingDay(900), needs: '', emergencyContact: 'Ana' };
    await addTraveler(customer, { ...traveler, bookingId });
    const travelerId = (await listTravelers(customer, bookingId))[0]?.id;
    const check = async (decision: string) => {
      await sendDocument(customer, { travelerId, kind: 'passport', file: PHOTO });
      const documentId = await newest('traveler_documents');
      return heard(async () => checkDocument(await staff(), { documentId, decision, reason: 'The number P1234567 is not readable' }));
    };
    await clearMails();
    expect(await check('rejected')).toEqual([[customer.accountId, 'A travel document has to be sent again']]);
    expect((await mails()).map(({ text }) => text).join()).not.toMatch(/P1234567|readable/);
    expect(await check('verified')).toEqual([]);
  });

  it('about visits, and so does the person who had them', async () => {
    const [customer, first, second] = [await addPerson('customer'), await addPerson('travel_staff'), await addPerson('travel_staff')];
    await askForAppointment(customer, { day: officeDay(7), hour: '9', topic: 'Plans' });
    const appointmentId = await newest('appointments');
    expect(await heard(() => confirmAppointment(first, { appointmentId }))).toEqual([[customer.accountId, 'Your visit is confirmed']]);
    expect(await heard(() => confirmAppointment(second, { appointmentId }))).toEqual([[first.accountId, `Somebody else receives ${customer.name}`]]);
    expect(await heard(() => moveAppointment(second, { appointmentId, day: officeDay(9), hour: '14' }))).toEqual([[customer.accountId, 'Your visit has a new time']]);
    expect(await lastText()).toMatch(/at 2:00 PM\.$/);
    expect(await heard(() => cancelAppointment(customer, { appointmentId, reason: '' }))).toEqual([[second.accountId, `${customer.name} does not come`]]);
    expect(await heard(() => addAppointment(first, { customerId: customer.customerId, day: officeDay(9), hour: '15', topic: 'Visa' }))).toHaveLength(1);
    const added = await newest('appointments');
    expect(await heard(() => cancelAppointment(first, { appointmentId: added, reason: 'Ill' }))).toEqual([[customer.accountId, 'Your visit was cancelled']]);
  });

  it('about the group when the trip is confirmed, and nobody hears of their own work', async () => {
    const guide = await addPerson('tour_guide');
    const departureId = await addTour({ guide });
    const [going, unpaid] = [await addBooking({ departureId }), await addBooking({ departureId })];
    await pay(going, '20,000');
    expect(await heard(() => informGroup(guide, { departureId, text: 'Bring a hat' }))).toEqual([
      [going.customer.accountId, `${guide.name} wrote about TRIP`],
    ]);
    expect(await heard(() => cancelOwnTrip(unpaid.customer, { bookingId: unpaid.bookingId }))).toEqual([]);
    const all = await heard(async () => cancelDeparture(await manager(), { departureId, reason: 'Storm' }));
    expect(all).toEqual([
      [going.customer.accountId, 'Your trip was cancelled: TRIP'],
      [guide.accountId, 'A tour you guide was cancelled'],
    ]);
  });
});

describe('the longest names', () => {
  it('fit in every message about a trip', async () => {
    const guide = await addPerson('tour_guide');
    await rows(sql`UPDATE accounts SET name = ${'G'.repeat(80)} WHERE id = ${guide.accountId}`);
    const serviceId = await addTrip('scheduled', { name: 'T'.repeat(100), documents: ['id'] });
    const departureId = await addTour({ guide, serviceId });
    const trip = await addBooking({ departureId });
    await pay(trip, '20,000');
    await informGroup({ ...guide, name: 'G'.repeat(80) }, { departureId, text: 'Bring a hat' });
    await cancelDeparture(await manager(), { departureId, reason: 'Storm' });
    const { messages } = await listMessages(trip.customer, {});
    expect(messages.map(({ title }) => title.length)).toHaveLength(4);
    expect(messages.some(({ title }) => title.startsWith('G'.repeat(80)) && title.endsWith('T'.repeat(100)))).toBe(true);
  });
});

describe('staff hear', () => {
  it('about work that is given to them, and what happens to it', async () => {
    const person = await addPerson('travel_staff');
    const trip = await addOrder();
    expect(await heard(async () => assignOrder(await manager(), { orderId: trip.orderId, accountId: person.accountId }))).toEqual([
      [person.accountId, 'A trip to prepare: TRIP'],
    ]);
    expect(await heard(async () => cancelBooking(await staff(), { bookingId: trip.bookingId, by: 'customer', reason: 'Ill' }))).toEqual([
      [trip.customer.accountId, 'Your trip was cancelled: TRIP'],
      [person.accountId, `Cancelled: ${trip.customer.name}, TRIP`],
    ]);
    const own = await addOrder(person);
    expect(await heard(() => cancelBooking(person, { bookingId: own.bookingId, by: 'customer', reason: 'Ill' }))).toHaveLength(1);
  });

  it('about a tour to guide once, and about their leave', async () => {
    const guide = await addPerson('tour_guide');
    const departureId = await addTour();
    const assign = async (guideId: number | '') => heard(async () => assignGuide(await manager(), { departureId, guideId }));
    expect(await assign(guide.accountId)).toEqual([[guide.accountId, 'A tour for you: TRIP']]);
    expect(await assign(guide.accountId)).toEqual([]);
    expect(await assign('')).toEqual([]);
    for (const [decision, title] of [['rejected', 'Your leave was not approved'], ['approved', 'Your leave was approved']]) {
      await requestLeave(guide, { from: comingDay(100), to: comingDay(101), reason: 'Rest' });
      const leaveId = await newest('leaves');
      expect(await heard(async () => answerLeave(await manager(), { leaveId, decision, answer: 'As agreed' }))).toEqual([[guide.accountId, title]]);
    }
  });

  it('never by email', async () => {
    await clearMails();
    await sendAnnouncement(await manager(), { audience: 'everybody', title: 'Hello', text: 'All' });
    expect(await mails()).toEqual([]);
  });
});

describe('somebody whose account is closed', () => {
  it('gets the email without a link to a page they cannot open', async () => {
    const trip = await addBooking();
    const confirm = async (bookingId: number) => {
      await clearMails();
      await confirmBooking(await staff(), { bookingId, reason: 'Trusted' });
      return (await mails())[0];
    };
    await rows(sql`UPDATE accounts SET status = 'inactive' WHERE id = ${trip.customer.accountId}`);
    const mail = await confirm(trip.bookingId);
    expect(mail).toMatchObject({ to: trip.customer.email });
    expect(mail?.text).not.toContain('my-trips');
    expect((await confirm((await addBooking()).bookingId))?.text).toContain('my-trips');
  });
});

describe('somebody without an account', () => {
  it('gets an email without a link to a page they cannot open', async () => {
    const customerId = await addCustomer(await staff(), { name: 'Rosa Dizon', email: 'rosa@travelers.example', phone: '', address: '', note: '' });
    const serviceId = await addTrip('any_date');
    const bookingId = await bookForCustomer(await staff(), { customerId, serviceId, price: await shownPrice(serviceId), departureId: '', startsOn: comingDay(60), people: '2', note: '' });
    await clearMails();
    expect(await heard(async () => confirmBooking(await staff(), { bookingId, reason: 'Trusted' }))).toEqual([['rosa@travelers.example', 'Your trip is confirmed: TRIP']]);
    const [mail] = await mails();
    expect(mail).toMatchObject({ to: 'rosa@travelers.example' });
    expect(mail?.text).not.toContain('my-trips');
  });

  it('is called when there is no email, by the person who works on the trip', async () => {
    const [person, colleague] = [await addPerson('travel_staff'), await staff()];
    const trip = await addWalkIn(colleague);
    expect(await heard(() => confirmBooking(colleague, { bookingId: trip.bookingId, reason: 'Trusted' }))).toEqual([]);
    const charge = async () => heard(async () => addCharge(await accountant(), { invoiceId: trip.invoiceId, kind: 'charge', label: 'Room', amount: '300' }));
    const everybody = await charge();
    expect(everybody).toEqual(expect.arrayContaining([[person.accountId, 'Please call Benito Luna'], [colleague.accountId, 'Please call Benito Luna']]));
    const { id: orderId } = await one<{ id: string }>(sql`SELECT id FROM service_orders WHERE booking_id = ${trip.bookingId}`);
    await assignOrder(await manager(), { orderId, accountId: person.accountId });
    expect(await charge()).toEqual([[person.accountId, 'Please call Benito Luna']]);
    expect(await lastText()).toContain('0900 555 0142');
  });
});

describe('own messages', () => {
  it('are listed with the newest first, and opened by nobody else', async () => {
    const trip = await addBooking();
    await pay(trip, '20,000');
    const { messages, unread } = await listMessages(trip.customer, {});
    expect(messages.map(({ title }) => title.split(':')[0])).toEqual(['Your payment arrived', 'Your trip is confirmed']);
    expect(unread).toBe(2);
    const messageId = messages[1]?.id;
    for (const other of [await addPerson('customer'), await manager(), await addPerson('administrator')]) {
      const { refusal, changed } = await outcomeOf(() => openMessage(other, { messageId }));
      expect(refusal).toMatch(/does not exist/);
      expect(changed).toEqual([]);
      expect((await listMessages(other, {})).messages.some(({ id }) => id === messageId)).toBe(false);
    }
    expect(await openMessage(trip.customer, { messageId })).toBe(`/my-trips/${trip.bookingId}`);
    expect((await listMessages(trip.customer, {})).unread).toBe(1);
    for (const wrong of [undefined, null, '', '0', [], {}, "' OR 1=1 --", '99999999999999999999']) await refusalOf(() => openMessage(trip.customer, { messageId: wrong }));
    const other = await addBooking();
    await pay(other, '20,000');
    await readAllMessages(trip.customer);
    expect([(await listMessages(trip.customer, {})).unread, (await listMessages(other.customer, {})).unread]).toEqual([0, 2]);
  });

  it('come from an announcement only to the people it is for', async () => {
    const [customer, guide, away] = [await addPerson('customer'), await addPerson('tour_guide'), await addPerson('tour_guide', 'inactive')];
    const planner = await manager();
    const titles = async (person: Actor) => (await listMessages(person, {})).messages.map(({ title }) => title);
    await sendAnnouncement(planner, { audience: 'customers', title: 'For customers', text: 'One' });
    await sendAnnouncement(planner, { audience: 'staff', title: 'For staff', text: 'Two' });
    await sendAnnouncement(planner, { audience: 'everybody', title: 'For all', text: 'Three' });
    expect(await titles(customer)).toEqual(['For all', 'For customers']);
    expect(await titles(guide)).toEqual(['For all', 'For staff']);
    expect(await titles(away)).toEqual([]);
    const { messages } = await listMessages(customer, {});
    expect(await openMessage(customer, { messageId: messages[0]?.id })).toBe('/messages');
  });
});

describe('an email', () => {
  it('is not sent for a change that was refused', async () => {
    const trip = await addBooking();
    await clearMails();
    const { changed } = await outcomeOf(async () => cancelBooking(await staff(), { bookingId: trip.bookingId, by: 'agency', reason: '' }));
    expect(changed).toEqual([]);
    expect(await mails()).toEqual([]);
  });

  it('waits when the mail service is down, and the change is still saved', async () => {
    const trip = await addBooking();
    const folder = process.env.MAIL_FOLDER ?? '';
    await mkdir(folder, { recursive: true });
    const broken = join(folder, 'broken');
    await writeFile(broken, '');
    const silent = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const state = async () => one(sql`SELECT mail_status, mail_tries FROM notifications WHERE account_id = ${trip.customer.accountId}`);
    try {
      process.env.MAIL_FOLDER = join(broken, 'inside');
      await confirmBooking(await staff(), { bookingId: trip.bookingId, reason: 'Trusted' });
      expect(await one(sql`SELECT status FROM bookings WHERE id = ${trip.bookingId}`)).toEqual({ status: 'confirmed' });
      expect(await state()).toEqual({ mail_status: 'waiting', mail_tries: 1 });
      for (let tries = 0; tries < 3; tries += 1) await sendWaitingMails();
      expect(await state()).toEqual({ mail_status: 'waiting', mail_tries: 4 });
    } finally {
      process.env.MAIL_FOLDER = folder;
      silent.mockRestore();
    }
    await clearMails();
    // Two runs at the same moment send it once.
    const sent = await Promise.all([sendWaitingMails(), sendWaitingMails(), sendWaitingMails()]);
    expect(sent.reduce((sum, count) => sum + count, 0)).toBe(1);
    expect((await mails()).map(({ to }) => to)).toEqual([trip.customer.email]);
    expect(await state()).toEqual({ mail_status: 'sent', mail_tries: 5 });
    expect(await sendWaitingMails()).toBe(0);
  });

  it('is left to the run that is already sending it', async () => {
    const { accountId, email } = await addPerson('customer');
    const { id } = await one<{ id: string }>(
      sql`INSERT INTO notifications (account_id, email, title, text, mail_status) VALUES (${accountId}, ${email}, 'A', 'B', 'waiting') RETURNING id`,
    );
    await whileChanging(sql`UPDATE notifications SET mail_status = 'sent' WHERE id = ${id}`, sendWaitingMails);
    expect(await mails()).toEqual([]);
  });

  it('is given up after five tries', async () => {
    const { accountId, email } = await addPerson('customer');
    await rows(sql`INSERT INTO notifications (account_id, email, title, text, mail_status, mail_tries) VALUES (${accountId}, ${email}, 'A', 'B', 'waiting', 4)`);
    const folder = process.env.MAIL_FOLDER ?? '';
    const broken = join(folder, 'broken');
    await mkdir(folder, { recursive: true });
    await writeFile(broken, '');
    const silent = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      process.env.MAIL_FOLDER = join(broken, 'inside');
      await sendWaitingMails();
    } finally {
      process.env.MAIL_FOLDER = folder;
      silent.mockRestore();
    }
    expect(await one(sql`SELECT mail_status FROM notifications WHERE account_id = ${accountId}`)).toEqual({ mail_status: 'failed' });
  });
});

describe('reminders', () => {
  it('come a week before, the day before and once when it is late', async () => {
    const trip = await addBooking();
    const { customer } = trip;
    await pay(trip, '6,000');
    const titles = async (days: number) =>
      daysLater(days, async () => {
        await remindCustomers();
        await remindCustomers();
        const own = sql`account_id = ${customer.accountId} AND occasion IS NOT NULL`;
        return (await rows<{ title: string }>(sql`SELECT split_part(title, ':', 1) AS title FROM notifications WHERE ${own} ORDER BY id`)).map(({ title }) => title);
      });
    // The balance is due 45 days from now, and the travelers a day later.
    expect(await titles(0)).toEqual([]);
    expect(await titles(37)).toEqual([]);
    expect(await titles(38)).toEqual(['Still to do']);
    expect(await titles(39)).toEqual(['Still to do', 'Still to do']);
    expect(await titles(43)).toHaveLength(2);
    expect(await titles(44)).toHaveLength(3);
    expect((await titles(47)).slice(-2)).toEqual(['This is late', 'This is late']);
    const count = (await titles(48)).length;
    expect(await titles(59)).toHaveLength(count);
    expect(await titles(60)).toHaveLength(count);
  });

  it('reach everybody else when one cannot be saved', async () => {
    const trips = [await addBooking(), await addBooking(), await addBooking()];
    for (const trip of trips) await pay(trip, '6,000');
    const [first] = trips;
    await failFor('notifications', 'INSERT', sql`NEW.account_id = ${sql.raw(String(first?.customer.accountId))}`, async () => {
      await daysLater(47, async () => expect(remindCustomers()).rejects.toThrow('The customers of 1 trip could not be reminded.'));
    });
    const reminded = async (trip: TestTrip | undefined) =>
      (await rows(sql`SELECT 1 FROM notifications WHERE account_id = ${trip?.customer.accountId} AND occasion IS NOT NULL`)).length;
    expect([await reminded(trips[0]), await reminded(trips[1]), await reminded(trips[2])]).toEqual([0, 2, 2]);
    await daysLater(47, remindCustomers);
    expect(await reminded(first)).toBe(2);
  });

  it('leave somebody alone who just booked', async () => {
    const customer = await addPerson('customer');
    const serviceId = await addTrip('any_date');
    await bookTrip(customer, { serviceId, price: await shownPrice(serviceId), departureId: '', startsOn: comingDay(5), people: '1', note: '' });
    const mine = () => rows(sql`SELECT 1 FROM notifications WHERE account_id = ${customer.accountId}`);
    await remindCustomers();
    expect(await mine()).toEqual([]);
    await daysLater(1.1, remindCustomers);
    expect((await mine()).length).toBeGreaterThan(0);
  });
});

describe('work that waits', () => {
  it('is counted for the people whose job it is, and for nobody else', async () => {
    const [person, accounting, planner] = [await staff(), await accountant(), await manager()];
    const before = { person: await whatWaits(person), accounting: await whatWaits(accounting), planner: await whatWaits(planner) };
    expect(Object.keys(before.person).sort()).toEqual(['appointments', 'messages', 'quotations', 'requests']);
    expect(Object.keys(before.accounting).sort()).toEqual(['messages', 'payments', 'refunds']);
    expect(Object.keys(before.planner).sort()).toEqual(['leave', 'messages', 'orders']);
    for (const role of ['customer', 'administrator', 'tour_guide'] as const) expect(await whatWaits(await addPerson(role))).toEqual({ messages: 0 });

    const trip = await addBooking();
    await pay(trip, '6,000');
    await sendPayment(trip, '1,000');
    await askForAppointment(trip.customer, { day: officeDay(30), hour: '9', topic: 'Plans' });
    await askForQuotation(trip.customer, { serviceId: await addTrip('on_request'), startsOn: comingDay(40), days: '3', people: '4', wishes: 'Calm' });
    const other = await addBooking();
    await pay(other, '6,000');
    await requestChange(other.customer, { bookingId: other.bookingId, kind: 'cancel', departureId: '', startsOn: '', reason: 'Ill' });
    const cancelled = await addBooking();
    await pay(cancelled, '6,000');
    await cancelBooking(person, { bookingId: cancelled.bookingId, by: 'agency', reason: 'Storm' });
    await requestLeave(accounting, { from: comingDay(200), to: comingDay(201), reason: 'Rest' });
    const more = (now: Record<string, number>, then: Record<string, number>, name: string) => (now[name] ?? 0) - (then[name] ?? 0);
    const now = { person: await whatWaits(person), accounting: await whatWaits(accounting), planner: await whatWaits(planner) };
    for (const name of ['appointments', 'quotations', 'requests']) expect(more(now.person, before.person, name), name).toBe(1);
    for (const name of ['payments', 'refunds']) expect(more(now.accounting, before.accounting, name), name).toBe(1);
    expect([more(now.planner, before.planner, 'leave'), more(now.planner, before.planner, 'orders')]).toEqual([1, 2]);
  });
});

describe('an announcement', () => {
  it('needs somebody to read it', async () => {
    await rows(sql`UPDATE accounts SET status = 'inactive' WHERE role = 'customer'`);
    expect(await refusalOf(async () => sendAnnouncement(await manager(), { audience: 'customers', title: 'Hello', text: 'You' }))).toMatch(/nobody to read/);
  });
});

describe('the jobs', () => {
  it('run one after the other, and a failing one does not stop the rest', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const report = await runJobs({
      first: async () => 2,
      second: async () => {
        throw new Error('Down');
      },
      third: async () => 3,
    });
    silent.mockRestore();
    expect(report).toEqual({ first: 2, second: 'failed', third: 3 });
  });

  it('release every unpaid trip that can be released, and name the ones that cannot', async () => {
    const [stuck, other] = [await addBooking(), await addBooking()];
    await daysLater(3, async () => {
      await failFor('bookings', 'UPDATE', sql`NEW.id = ${sql.raw(String(stuck.bookingId))}`, async () => {
        await expect(releaseUnpaidBookings()).rejects.toThrow('1 unpaid booking could not be released.');
      });
      expect([await statusOf(stuck.bookingId), await statusOf(other.bookingId)]).toEqual(['pending', 'cancelled']);
      expect(await releaseUnpaidBookings()).toBe(1);
      expect(await statusOf(stuck.bookingId)).toBe('cancelled');
    });
  });

  it('release a trip that nobody paid for, and say so', async () => {
    const trip = await addBooking();
    await daysLater(3, async () => {
      const report = await runJobs();
      expect(Object.values(report)).not.toContain('failed');
    });
    const { messages } = await listMessages(trip.customer, {});
    expect(messages.some(({ title, text }) => title.startsWith('Your trip was cancelled') && text.includes('No payment arrived in time'))).toBe(true);
  });
});
