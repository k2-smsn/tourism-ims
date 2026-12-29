import { and, asc, desc, eq, gte, inArray, lt, lte, ne } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { serviceById, servicesByIds, type Service } from '@/modules/catalog';
import { isAway } from '@/modules/employees';
import { announce } from '@/modules/events';
import { accountNames, lockStaffMember, staffMembers } from '@/modules/identity';
import { addDays, today, type Day } from '@/platform/clock';
import { change, database, isDuplicate, type Change, type Queries } from '@/platform/database';
import { optional, readChoice, readComingDay, readId, readText, readWhole } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { showDate } from '@/platform/words';
import { departures, messages, PLANNED_STATUSES, type Departure, type GroupMessage } from './tables';

// READING

export interface DepartureView extends Departure {
  service: Service;
  guide: string | null;
}

export async function withNames(from: Queries, rows: Departure[]): Promise<DepartureView[]> {
  const services = await servicesByIds(from, rows.map((row) => row.serviceId));
  const guides = await accountNames(from, rows.map((row) => row.guideId));
  return rows.flatMap((row) => {
    const service = services.get(row.serviceId);
    return service ? [{ ...row, service, guide: row.guideId ? (guides.get(row.guideId) ?? null) : null }] : [];
  });
}

const LONGEST_LIST = 200;

export async function listDepartures(actor: Actor, filter: { when?: string }): Promise<DepartureView[]> {
  requirePermission(actor, 'departures.view');
  const past = filter.when === 'past';
  const rows = await database()
    .select()
    .from(departures)
    .where(past ? lt(departures.endsOn, today()) : gte(departures.endsOn, today()))
    .orderBy(past ? desc(departures.startsOn) : asc(departures.startsOn), asc(departures.id))
    .limit(LONGEST_LIST);
  return withNames(database(), rows);
}

export async function messagesOf(from: Queries, departureId: number): Promise<GroupMessage[]> {
  return from.select().from(messages).where(eq(messages.departureId, departureId)).orderBy(desc(messages.id));
}

export async function findDeparture(
  actor: Actor,
  departureId: unknown,
): Promise<{ departure: DepartureView; messages: GroupMessage[] } | null> {
  requirePermission(actor, 'departures.view');
  const rows = await database().select().from(departures).where(eq(departures.id, readId(departureId, 'a departure')));
  const [departure] = await withNames(database(), rows);
  return departure ? { departure, messages: await messagesOf(database(), departure.id) } : null;
}

export async function listGuides(actor: Actor): Promise<{ accountId: number; name: string }[]> {
  requirePermission(actor, 'departures.manage');
  return (await staffMembers(database(), ['tour_guide'])).filter(({ status }) => status === 'active');
}

// CHANGING

export async function lockDeparture(tx: Change, id: number): Promise<Departure> {
  const [departure] = await tx.select().from(departures).where(eq(departures.id, id)).for('update');
  if (!departure) throw new Refusal('That departure does not exist.');
  return departure;
}

// A departure can be planned until it is over.
export function requirePlanned(departure: Departure): void {
  if (!PLANNED_STATUSES.some((status) => status === departure.status)) throw new Refusal(`This departure is ${departure.status}.`);
}

export const nameOf = async (from: Queries, departure: Departure) =>
  `${(await serviceById(from, departure.serviceId)).name} on ${showDate(departure.startsOn)}`;

export async function addDeparture(actor: Actor, input: { serviceId: unknown; startsOn: unknown; seats: unknown }): Promise<number> {
  requirePermission(actor, 'departures.manage');
  const serviceId = readId(input.serviceId, 'a service');
  const startsOn = readComingDay(input.startsOn, 'startsOn', 'first day');
  const seats = readWhole(input.seats, 'seats', 'seats', 1, 200);
  try {
    return await change(async (tx) => {
      const service = await serviceById(tx, serviceId);
      if (service.kind !== 'scheduled') throw new Refusal('Only a scheduled tour has departures.', 'serviceId');
      const endsOn = addDays(startsOn, service.days - 1);
      const [departure] = await tx.insert(departures).values({ serviceId, startsOn, endsOn, seats }).returning();
      if (!departure) throw new Error('The departure was not saved.');
      record(tx, actor, {
        action: 'Add departure',
        subject: 'Departures',
        subjectId: departure.id,
        summary: `${service.name} on ${showDate(startsOn)} with ${seats} seats`,
      });
      await announce(tx, actor, 'offer changed', {});
      return departure.id;
    });
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('This tour already leaves on that day.', 'startsOn');
    throw error;
  }
}

export async function changeSeats(actor: Actor, input: { departureId: unknown; seats: unknown }): Promise<void> {
  requirePermission(actor, 'departures.manage');
  const id = readId(input.departureId, 'a departure');
  const seats = readWhole(input.seats, 'seats', 'seats', 1, 200);
  await change(async (tx) => {
    const departure = await lockDeparture(tx, id);
    requirePlanned(departure);
    if (seats < departure.seatsTaken) throw new Refusal(`${departure.seatsTaken} seats are already taken.`, 'seats');
    await tx.update(departures).set({ seats }).where(eq(departures.id, id));
    record(tx, actor, {
      action: 'Change seats',
      subject: 'Departures',
      subjectId: id,
      summary: await nameOf(tx, departure),
      before: { seats: departure.seats },
      after: { seats },
    });
    await announce(tx, actor, 'offer changed', {});
  });
}

export async function openDeparture(actor: Actor, input: { departureId: unknown; open: unknown }): Promise<void> {
  requirePermission(actor, 'departures.manage');
  const id = readId(input.departureId, 'a departure');
  const status = readChoice(input.open, ['yes', 'no'], 'open', 'answer') === 'yes' ? 'open' : 'closed';
  await change(async (tx) => {
    const departure = await lockDeparture(tx, id);
    requirePlanned(departure);
    if (departure.status === status) return;
    await tx.update(departures).set({ status }).where(eq(departures.id, id));
    record(tx, actor, {
      action: status === 'open' ? 'Open departure' : 'Close departure',
      subject: 'Departures',
      subjectId: id,
      summary: await nameOf(tx, departure),
    });
    await announce(tx, actor, 'offer changed', {});
  });
}

async function hasOtherDeparture(from: Queries, guideId: number, start: Day, end: Day, except = 0): Promise<boolean> {
  const rows = await from
    .select()
    .from(departures)
    .where(
      and(
        eq(departures.guideId, guideId), ne(departures.status, 'cancelled'), ne(departures.id, except),
        lte(departures.startsOn, end), gte(departures.endsOn, start),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

// An empty choice takes the guide away again.
export async function assignGuide(actor: Actor, input: { departureId: unknown; guideId: unknown }): Promise<void> {
  requirePermission(actor, 'departures.manage');
  const id = readId(input.departureId, 'a departure');
  const guideId = optional(input.guideId, (value) => readId(value, 'a guide'));
  await change(async (tx) => {
    // The guide is held first, in the same order as when leave is approved or an account is closed.
    const guide = guideId ? await lockStaffMember(tx, guideId, 'tour_guide') : null;
    const departure = await lockDeparture(tx, id);
    requirePlanned(departure);
    if (guide) {
      if (await isAway(tx, guide.accountId, departure.startsOn, departure.endsOn)) {
        throw new Refusal(`${guide.name} is on leave on these days.`, 'guideId');
      }
      if (await hasOtherDeparture(tx, guide.accountId, departure.startsOn, departure.endsOn, id)) {
        throw new Refusal(`${guide.name} already guides another tour on these days.`, 'guideId');
      }
    }
    await tx.update(departures).set({ guideId }).where(eq(departures.id, id));
    const names = await accountNames(tx, [departure.guideId]);
    record(tx, actor, {
      action: 'Assign guide',
      subject: 'Departures',
      subjectId: id,
      summary: await nameOf(tx, departure),
      before: { guide: names.get(departure.guideId ?? 0) ?? null },
      after: { guide: guide?.name ?? null },
    });
    if (guide && guide.accountId !== departure.guideId) await announce(tx, actor, 'guide assigned', { departureId: id, accountId: guide.accountId });
  });
}

export async function cancelDeparture(actor: Actor, input: { departureId: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'departures.manage');
  const id = readId(input.departureId, 'a departure');
  const reason = readText(input.reason, 'reason', 'reason', 300);
  await change(async (tx) => {
    const departure = await lockDeparture(tx, id);
    requirePlanned(departure);
    if (departure.endsOn < today()) throw new Refusal('This tour is over, so it can only be completed.');
    await tx.update(departures).set({ status: 'cancelled', cancelReason: reason }).where(eq(departures.id, id));
    record(tx, actor, {
      action: 'Cancel departure',
      subject: 'Departures',
      subjectId: id,
      summary: `${await nameOf(tx, departure)}: ${reason}`,
      before: { status: departure.status },
      after: { status: 'cancelled' },
    });
    await announce(tx, actor, 'departure cancelled', { departureId: id, reason });
    await announce(tx, actor, 'offer changed', {});
  });
}

// REACTIONS

// A guide is needed until the last departure is finished, so somebody else has to take over first.
export async function onStaffLeavesRole(tx: Change, _: unknown, { accountId, name, role }: { accountId: number; name: string; role: string }) {
  if (role !== 'tour_guide') return;
  const rows = await tx
    .select()
    .from(departures)
    .where(and(eq(departures.guideId, accountId), inArray(departures.status, PLANNED_STATUSES)))
    .limit(1);
  if (rows.length > 0) throw new Refusal(`${name} still guides a departure. Give it to another guide first.`);
}

export async function onLeaveApproved(tx: Change, _: unknown, { accountId, from, to }: { accountId: number; from: Day; to: Day }) {
  if (await hasOtherDeparture(tx, accountId, from, to)) {
    throw new Refusal('This guide has a departure on these days. Give it to another guide first.');
  }
}
