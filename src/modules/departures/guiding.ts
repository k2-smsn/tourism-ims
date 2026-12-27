import { and, asc, eq, ne } from 'drizzle-orm';
import { requireOneOf, requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { today } from '@/platform/clock';
import { change, database, type Change } from '@/platform/database';
import { readId, readLines } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { lockDeparture, messagesOf, nameOf, withNames, type DepartureView } from './planning';
import { departures, messages, type Departure, type GroupMessage } from './tables';

// THE WORK OF THE GUIDE

export async function listOwnDepartures(actor: Actor): Promise<(DepartureView & { messages: GroupMessage[] })[]> {
  requirePermission(actor, 'departures.guide');
  const rows = await database()
    .select()
    .from(departures)
    .where(and(eq(departures.guideId, actor.accountId), ne(departures.status, 'cancelled'), ne(departures.status, 'completed')))
    .orderBy(asc(departures.startsOn));
  const views = await withNames(database(), rows);
  return Promise.all(views.map(async (view) => ({ ...view, messages: await messagesOf(database(), view.id) })));
}

// Only the guide of a departure leads it. The manager does it when there is no guide, so it can always be finished.
async function lockLedBy(tx: Change, actor: Actor, id: number): Promise<Departure> {
  const departure = await lockDeparture(tx, id);
  const leads = departure.guideId ? departure.guideId === actor.accountId : actor.permissions.has('departures.manage');
  if (!leads) throw new Refusal(departure.guideId ? 'Only the guide of this departure can do this.' : 'This departure has no guide yet.');
  if (!['open', 'closed'].includes(departure.status)) throw new Refusal(`This departure is ${departure.status}.`);
  return departure;
}

export async function informGroup(actor: Actor, input: { departureId: unknown; text: unknown }): Promise<void> {
  requireOneOf(actor, 'departures.guide', 'departures.manage');
  const id = readId(input.departureId, 'a departure');
  const text = readLines(input.text, 'text', 'message', 1000);
  await change(async (tx) => {
    const departure = await lockLedBy(tx, actor, id);
    await tx.insert(messages).values({ departureId: id, author: actor.name, text });
    record(tx, actor, { action: 'Inform group', subject: 'Departures', subjectId: id, summary: await nameOf(tx, departure) });
    await announce(tx, actor, 'group informed', { departureId: id, author: actor.name, text });
  });
}

export async function completeDeparture(actor: Actor, input: { departureId: unknown }): Promise<void> {
  requireOneOf(actor, 'departures.guide', 'departures.manage');
  const id = readId(input.departureId, 'a departure');
  await change(async (tx) => {
    const departure = await lockLedBy(tx, actor, id);
    if (today() < departure.endsOn) throw new Refusal(`This tour ends on ${departure.endsOn}. It can be finished from then on.`);
    await tx.update(departures).set({ status: 'completed' }).where(eq(departures.id, id));
    record(tx, actor, {
      action: 'Complete departure',
      subject: 'Departures',
      subjectId: id,
      summary: await nameOf(tx, departure),
      before: { status: departure.status },
      after: { status: 'completed' },
    });
    await announce(tx, actor, 'departure completed', { departureId: id });
  });
}
