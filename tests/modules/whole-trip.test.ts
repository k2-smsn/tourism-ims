import { expect, it } from 'vitest';
import type { Actor } from '@/modules/access';
import { findTampering } from '@/modules/audit';
import { bookTrip, findBooking } from '@/modules/bookings';
import { addService, addServiceTask, publishService } from '@/modules/catalog';
import { addDeparture, assignGuide, completeDeparture, informGroup, listOwnDepartures } from '@/modules/departures';
import { choosePassword, findActor, finishSignUp, inviteStaff, requestSignUp, signIn } from '@/modules/identity';
import { inviteFirstAdministrator } from '@/modules/identity/system';
import { listMessages, whatWaits } from '@/modules/notifications';
import { assignOrder, completeOrder, findOrder, finishTask, listOrders } from '@/modules/orders';
import { checkProof, listProofs, sendProof } from '@/modules/payment-proofs';
import { readinessOf } from '@/modules/readiness';
import { reportMoney, reportTrips } from '@/modules/reports';
import { addSupplier } from '@/modules/suppliers';
import { addTraveler, checkDocument, listGroup, listTravelers, sendDocument } from '@/modules/travelers';
import { addDays, today } from '@/platform/clock';
import { PHOTO, shownPrice } from '../support/shop';
import { clearMails, daysLater, linkIn, mails, PASSWORD, refusalOf } from '../support/world';

const visitor = { address: '203.0.113.9' };

async function enter(email: string): Promise<Actor> {
  const actor = await findActor(await signIn(visitor, { email, password: PASSWORD }), visitor.address);
  if (!actor) throw new Error(`${email} could not sign in.`);
  return actor;
}

// The smallest agency has one person for each job. It has to get through a whole trip without anybody who helps out.
it('one person for each job brings a trip from an empty system to its end', async () => {
  const first = await inviteFirstAdministrator({ name: 'Ada Reyes', email: 'ada@islaya.example' });
  await choosePassword(visitor, { link: linkIn({ to: '', subject: '', text: first }), password: PASSWORD });
  const administrator = await enter('ada@islaya.example');
  const hire = async (role: string) => {
    const email = `${role}@islaya.example`;
    await clearMails();
    await inviteStaff(administrator, { name: `Sam ${role.replace('_', ' ')}`, email, role });
    await choosePassword(visitor, { link: linkIn((await mails())[0]), password: PASSWORD });
    return enter(email);
  };
  const [manager, staff, accounting, guide] = [await hire('manager'), await hire('travel_staff'), await hire('accounting'), await hire('tour_guide')];

  // Something to sell.
  const serviceId = await addService(manager, {
    kind: 'scheduled', name: 'Batanes in five days', place: 'Batanes', scene: 'mountain', summary: 'Green hills and wind.', description: 'Walks and stone houses.',
    days: '5', price: '20,000', downPaymentPercent: '30', documents: ['id'],
  });
  await addServiceTask(manager, { serviceId, kind: 'reservation', title: 'Book the house', daysBefore: 20 });
  await addServiceTask(manager, { serviceId, kind: 'preparation', title: 'Send the packing list', daysBefore: 7 });
  await publishService(manager, { serviceId, published: 'yes' });
  const departureId = await addDeparture(manager, { serviceId, startsOn: addDays(today(), 40), seats: '8' });
  await assignGuide(manager, { departureId, guideId: guide.accountId });

  // A visitor becomes a customer and books.
  await clearMails();
  await requestSignUp(visitor, { email: 'lia@travelers.example' });
  await finishSignUp(visitor, { link: linkIn((await mails())[0]), name: 'Lia Santos', password: PASSWORD, agreed: 'yes' });
  const customer = await enter('lia@travelers.example');
  const bookingId = await bookTrip(customer, { serviceId, price: await shownPrice(serviceId), departureId, startsOn: '', people: '1', note: '' });
  const invoiceId = (await findBooking(staff, bookingId))?.booking.invoiceId;
  const pay = async (amount: string, reference: string) => {
    await sendProof(customer, { invoiceId, amount, reference, file: PHOTO });
    expect(await whatWaits(accounting)).toMatchObject({ payments: 1 });
    await checkProof(accounting, { proofId: (await listProofs(accounting, {})).proofs[0]?.id, decision: 'verified', reason: '' });
  };
  await pay('6,000', 'A 1');
  expect(await whatWaits(manager)).toMatchObject({ orders: 1 });

  // The office prepares it, and the customer does their part.
  const orderId = (await listOrders(manager, {})).orders[0]?.id;
  await assignOrder(manager, { orderId, accountId: staff.accountId });
  const supplierId = await addSupplier(staff, { name: 'Stone House', kind: 'rooms', contact: '', phone: '', email: '', note: '' });
  const [house, list] = (await findOrder(staff, orderId))?.tasks ?? [];
  await finishTask(staff, { taskId: house?.id, supplierId, reference: 'SH 12' });
  await finishTask(staff, { taskId: list?.id, supplierId: '', reference: '' });
  await addTraveler(customer, { bookingId, name: 'Lia Santos', birthdate: '1991-05-20', passportNumber: '', passportExpiresOn: '', needs: 'Slow walks', emergencyContact: 'Ana Santos' });
  const [traveler] = await listTravelers(customer, bookingId);
  await sendDocument(customer, { travelerId: traveler?.id, kind: 'id', file: PHOTO });
  await checkDocument(staff, { documentId: (await listTravelers(staff, bookingId))[0]?.documents[0]?.id, decision: 'verified', reason: '' });
  expect((await readinessOf(customer, bookingId))?.checks.filter((check) => !check.done).map((check) => check.name)).toEqual(['payment']);
  await pay('14,000', 'A 2');
  expect((await readinessOf(staff, bookingId))?.state).toBe('ready');

  // They travel and come home.
  await informGroup(guide, { departureId, text: 'We meet at six.' });
  expect((await listGroup(guide, departureId)).map(({ name, needs }) => [name, needs])).toEqual([['Lia Santos', 'Slow walks']]);
  await daysLater(45, async () => {
    expect(await refusalOf(() => completeOrder(staff, { orderId }))).toBeTruthy();
    await completeDeparture(guide, { departureId });
    await completeOrder(staff, { orderId });
  });
  expect((await findBooking(staff, bookingId))?.booking.status).toBe('completed');
  expect((await listOwnDepartures(guide)).filter((departure) => departure.status === 'open')).toEqual([]);

  // Nothing is left over, every number agrees, and the trail is whole.
  for (const person of [manager, staff, accounting]) {
    const work = Object.entries(await whatWaits(person)).filter(([name, count]) => name !== 'messages' && count > 0);
    expect(work, person.role).toEqual([]);
  }
  expect(await reportMoney(manager, { period: 'this_year' })).toMatchObject({ received: 2_000_000, refunded: 0, open: { owed: 0, late: 0, waiting: 0, refunding: 0 } });
  expect((await reportTrips(manager, { period: 'this_year' })).total).toMatchObject({ trips: 1, people: 1, price: 2_000_000, cancelled: 0 });
  const heard = (await listMessages(customer, {})).messages.map(({ title }) => title.split(':')[0]);
  expect(heard).toEqual(['Sam tour guide wrote about Batanes in five days', 'Your payment arrived', 'Your payment arrived', 'Your trip is confirmed']);
  expect(await findTampering()).toBeNull();
});
