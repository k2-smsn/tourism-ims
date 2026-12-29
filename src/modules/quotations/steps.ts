import { and, count, eq } from 'drizzle-orm';
import { requireOneOf, requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { createBooking } from '@/modules/bookings';
import { serviceById } from '@/modules/catalog';
import { customerOf, customersByIds, lockCustomer } from '@/modules/customers';
import { announce } from '@/modules/events';
import { addDays, clock, hoursFromNow, today } from '@/platform/clock';
import { change, type Change } from '@/platform/database';
import { optional, readComingDay, readId, readLines, readMoney, readText, readWhole } from '@/platform/input';
import { showMoney } from '@/platform/money';
import { Refusal } from '@/platform/refusal';
import { stateOf } from './reading';
import { quotations, type Quotation } from './tables';

const MOST_WAITING = 5;
const VALID_HOURS = 7 * 24;
const LONGEST_TRIP = 60;

const nameOf = async (tx: Change, quotation: Pick<Quotation, 'id' | 'serviceId'>) =>
  `Quotation ${quotation.id}, ${(await serviceById(tx, quotation.serviceId)).name}`;

// ASKING

interface Wishes {
  serviceId: unknown;
  startsOn: unknown;
  days: unknown;
  people: unknown;
  wishes: unknown;
}

function readWishes(input: Wishes) {
  const startsOn = readComingDay(input.startsOn, 'startsOn', 'first day');
  return {
    serviceId: readId(input.serviceId, 'a trip'),
    startsOn,
    endsOn: addDays(startsOn, readWhole(input.days, 'days', 'number of days', 1, LONGEST_TRIP) - 1),
    people: readWhole(input.people, 'people', 'number of people', 1, 100),
    wishes: readLines(input.wishes, 'wishes', 'wishes', 2000),
  };
}

async function ask(tx: Change, actor: Actor, customerId: number, wanted: ReturnType<typeof readWishes>): Promise<number> {
  const service = await serviceById(tx, wanted.serviceId);
  if (!service.published || service.kind !== 'on_request') throw new Refusal('That trip does not need a quotation.');
  await lockCustomer(tx, customerId);
  const [waiting] = await tx
    .select({ total: count() })
    .from(quotations)
    .where(and(eq(quotations.customerId, customerId), eq(quotations.status, 'requested')));
  if ((waiting?.total ?? 0) >= MOST_WAITING) throw new Refusal(`${MOST_WAITING} requests are already waiting for an answer.`);
  const [quotation] = await tx.insert(quotations).values({ customerId, ...wanted }).returning();
  if (!quotation) throw new Error('The quotation was not saved.');
  record(tx, actor, { action: 'Ask for quotation', subject: 'Quotations', subjectId: quotation.id, summary: await nameOf(tx, quotation) });
  return quotation.id;
}

export async function askForQuotation(actor: Actor, input: Wishes): Promise<number> {
  requirePermission(actor, 'trips.own');
  const wanted = readWishes(input);
  return change(async (tx) => ask(tx, actor, (await customerOf(tx, actor)).id, wanted));
}

export async function askForCustomer(actor: Actor, input: Wishes & { customerId: unknown }): Promise<number> {
  requirePermission(actor, 'quotations.manage');
  const customerId = readId(input.customerId, 'a customer');
  const wanted = readWishes(input);
  return change((tx) => ask(tx, actor, customerId, wanted));
}

// ANSWERING

async function lockQuotation(tx: Change, id: number): Promise<Quotation> {
  const [quotation] = await tx.select().from(quotations).where(eq(quotations.id, id)).for('update');
  if (!quotation) throw new Refusal('That quotation does not exist.');
  if (quotation.status === 'accepted' || quotation.status === 'declined') throw new Refusal(`This quotation was already ${quotation.status}.`);
  return quotation;
}

// Sends the price, or a new one in place of the last. Every sending starts the seven days again.
export async function sendQuotation(actor: Actor, input: { quotationId: unknown; amount: unknown; plan: unknown }): Promise<void> {
  requirePermission(actor, 'quotations.manage');
  const id = readId(input.quotationId, 'a quotation');
  const plan = readLines(input.plan, 'plan', 'plan', 4000);
  const amount = readMoney(input.amount, 'amount', 'price', 100, 1_000_000_000);
  await change(async (tx) => {
    const quotation = await lockQuotation(tx, id);
    if (quotation.startsOn <= today()) throw new Refusal('The first day of this trip has passed. The customer has to ask again.');
    await tx.update(quotations).set({ status: 'sent', plan, amount, validUntil: hoursFromNow(VALID_HOURS) }).where(eq(quotations.id, id));
    record(tx, actor, {
      action: 'Send quotation',
      subject: 'Quotations',
      subjectId: id,
      summary: `${await nameOf(tx, quotation)}: ${showMoney(amount)}`,
      before: { amount: quotation.amount },
      after: { amount },
    });
    await announce(tx, actor, 'quotation answered', { quotationId: id, customerId: quotation.customerId, serviceId: quotation.serviceId, amount, reason: null });
  });
}

// Finds out for whom somebody answers. Customers answer for themselves, and staff accept only for somebody who cannot do it
// online.
async function lockToAnswer(tx: Change, actor: Actor, id: number): Promise<Quotation & { byStaff: boolean; online: boolean }> {
  const quotation = await lockQuotation(tx, id);
  const byStaff = actor.permissions.has('quotations.manage');
  if (!byStaff && (await customerOf(tx, actor)).id !== quotation.customerId) throw new Refusal('That quotation does not exist.');
  const customer = (await customersByIds(tx, [quotation.customerId])).get(quotation.customerId);
  return { ...quotation, byStaff, online: customer?.online !== false };
}

// Every sending has another last moment, so `validUntil` tells which price and plan were on the page.
export async function acceptQuotation(actor: Actor, input: { quotationId: unknown; validUntil: unknown }): Promise<number> {
  requireOneOf(actor, 'trips.own', 'quotations.manage');
  const id = readId(input.quotationId, 'a quotation');
  return change(async (tx) => {
    const quotation = await lockToAnswer(tx, actor, id);
    if (quotation.byStaff && quotation.online) throw new Refusal('This customer has an account and accepts the price there.');
    if (stateOf(quotation) !== 'sent' || quotation.amount === null) {
      throw new Refusal(quotation.status === 'sent' ? 'This price is no longer valid. Ask for a new one.' : 'There is no price yet.');
    }
    if (quotation.startsOn <= today()) throw new Refusal('The first day of this trip has passed. Please ask again.');
    if (input.validUntil !== quotation.validUntil?.toISOString()) {
      throw new Refusal('The office sent this price again after you opened the page. Open it again and look at the price and the plan.');
    }
    const { customerId, startsOn, endsOn, people, amount, wishes } = quotation;
    const bookingId = await createBooking(tx, actor, {
      service: await serviceById(tx, quotation.serviceId),
      departureId: null,
      note: wishes && wishes.slice(0, 1000),
      customerId, startsOn, endsOn, people, amount,
    });
    await tx.update(quotations).set({ status: 'accepted', bookingId }).where(eq(quotations.id, id));
    record(tx, actor, { action: 'Accept quotation', subject: 'Quotations', subjectId: id, summary: await nameOf(tx, quotation) });
    return bookingId;
  });
}

// Customers may leave out the reason. Staff have to give one, because the customer reads it.
export async function declineQuotation(actor: Actor, input: { quotationId: unknown; reason: unknown }): Promise<void> {
  requireOneOf(actor, 'trips.own', 'quotations.manage');
  const id = readId(input.quotationId, 'a quotation');
  const reason = optional(input.reason, (value) => readText(value, 'reason', 'reason', 300));
  await change(async (tx) => {
    const quotation = await lockToAnswer(tx, actor, id);
    if (quotation.byStaff && !reason) throw new Refusal('Say why, so the customer understands.', 'reason');
    await tx.update(quotations).set({ status: 'declined', declineReason: reason, declinedAt: clock.now() }).where(eq(quotations.id, id));
    record(tx, actor, { action: 'Decline quotation', subject: 'Quotations', subjectId: id, summary: await nameOf(tx, quotation) });
    await announce(tx, actor, 'quotation answered', { quotationId: id, customerId: quotation.customerId, serviceId: quotation.serviceId, amount: null, reason });
  });
}
