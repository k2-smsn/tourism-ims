import { and, asc, count, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { bigint, date, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { accountNames, lockStaffMember, staffMembers, type StaffMember } from '@/modules/identity';
import { addDays, daysBetween, today, type Day } from '@/platform/clock';
import { change, database, type Queries } from '@/platform/database';
import { optional, readChoice, readDay, readId, readText } from '@/platform/input';
import { Refusal } from '@/platform/refusal';

// Says who works here and who is away. Managers do not ask for leave here, because nobody could answer them.

const leaveStatus = pgEnum('leave_status', ['pending', 'approved', 'rejected', 'cancelled']);
const account = (name: string) => bigint(name, { mode: 'number' });

const leaves = pgTable('leaves', {
  id: account('id').primaryKey().generatedAlwaysAsIdentity(),
  accountId: account('account_id').notNull(),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  reason: text().notNull(),
  status: leaveStatus().notNull().default('pending'),
  answeredBy: account('answered_by'),
  answer: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Leave = typeof leaves.$inferSelect;

const LONGEST_LEAVE = 60;
const counts = inArray(leaves.status, ['pending', 'approved']);
const overlaps = (from: Day, to: Day) => and(lte(leaves.startsOn, to), gte(leaves.endsOn, from));

// READING

export async function listEmployees(actor: Actor): Promise<(StaffMember & { leaves: Leave[] })[]> {
  requirePermission(actor, 'employees.view');
  const members = await staffMembers(database());
  const coming = await database()
    .select()
    .from(leaves)
    .where(and(eq(leaves.status, 'approved'), gte(leaves.endsOn, today())))
    .orderBy(asc(leaves.startsOn));
  const owned = Map.groupBy(coming, (leave) => leave.accountId);
  return members.map((member) => ({ ...member, leaves: owned.get(member.accountId) ?? [] }));
}

export async function listLeaveRequests(actor: Actor): Promise<(Leave & { name: string })[]> {
  requirePermission(actor, 'leave.answer');
  const rows = await database().select().from(leaves).where(eq(leaves.status, 'pending')).orderBy(asc(leaves.startsOn));
  const names = await accountNames(database(), rows.map((row) => row.accountId));
  return rows.map((row) => ({ ...row, name: names.get(row.accountId) ?? '' }));
}

export async function listOwnLeave(actor: Actor): Promise<Leave[]> {
  requirePermission(actor, 'leave.request');
  return database().select().from(leaves).where(eq(leaves.accountId, actor.accountId)).orderBy(desc(leaves.startsOn)).limit(50);
}

export async function waitingLeave(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(leaves).where(eq(leaves.status, 'pending'));
  return found?.total ?? 0;
}

// Used by the modules that give work to somebody.
export async function isAway(from: Queries, accountId: number, start: Day, end: Day): Promise<boolean> {
  const rows = await from
    .select()
    .from(leaves)
    .where(and(eq(leaves.accountId, accountId), eq(leaves.status, 'approved'), overlaps(start, end)))
    .limit(1);
  return rows.length > 0;
}

// CHANGING

export async function requestLeave(actor: Actor, input: { from: unknown; to: unknown; reason: unknown }): Promise<void> {
  requirePermission(actor, 'leave.request');
  const from = readDay(input.from, 'from', 'first day', today(), addDays(today(), 365));
  const to = readDay(input.to, 'to', 'last day', from, addDays(from, LONGEST_LEAVE - 1));
  const reason = readText(input.reason, 'reason', 'reason', 300);
  await change(async (tx) => {
    await lockStaffMember(tx, actor.accountId);
    const [other] = await tx.select().from(leaves).where(and(eq(leaves.accountId, actor.accountId), counts, overlaps(from, to))).limit(1);
    if (other) throw new Refusal(`You already asked for leave from ${other.startsOn} to ${other.endsOn}.`, 'from');
    const [leave] = await tx.insert(leaves).values({ accountId: actor.accountId, startsOn: from, endsOn: to, reason }).returning();
    record(tx, actor, {
      action: 'Ask for leave',
      subject: 'Leave',
      subjectId: leave?.id,
      summary: `${actor.name} asked for ${daysBetween(from, to) + 1} days of leave from ${from}`,
    });
  });
}

export async function cancelLeave(actor: Actor, input: { leaveId: unknown }): Promise<void> {
  requirePermission(actor, 'leave.request');
  const id = readId(input.leaveId, 'a leave request');
  await change(async (tx) => {
    const [leave] = await tx.select().from(leaves).where(eq(leaves.id, id)).for('update');
    if (leave?.accountId !== actor.accountId) throw new Refusal('This is not one of your leave requests.');
    if (!['pending', 'approved'].includes(leave.status) || leave.startsOn <= today()) {
      throw new Refusal('Only leave that has not started can be cancelled.');
    }
    await tx.update(leaves).set({ status: 'cancelled' }).where(eq(leaves.id, id));
    record(tx, actor, {
      action: 'Cancel leave',
      subject: 'Leave',
      subjectId: id,
      summary: `${actor.name} cancelled the leave from ${leave.startsOn}`,
      before: { status: leave.status },
      after: { status: 'cancelled' },
    });
  });
}

export async function answerLeave(actor: Actor, input: { leaveId: unknown; decision: unknown; answer: unknown }): Promise<void> {
  requirePermission(actor, 'leave.answer');
  const id = readId(input.leaveId, 'a leave request');
  const status = readChoice(input.decision, ['approved', 'rejected'], 'decision', 'answer');
  const answer = optional(input.answer, (value) => readText(value, 'answer', 'note', 300));
  if (status === 'rejected' && !answer) throw new Refusal('Say why, so they can plan again.', 'answer');
  await change(async (tx) => {
    const [found] = await tx.select().from(leaves).where(eq(leaves.id, id));
    if (!found) throw new Refusal('That leave request does not exist.');
    // The person is held first, in the same order as when somebody gives them work.
    const member = await lockStaffMember(tx, found.accountId);
    const [leave] = await tx.select().from(leaves).where(eq(leaves.id, id)).for('update');
    if (leave?.status !== 'pending') throw new Refusal('This request was already answered or cancelled.');
    if (status === 'approved') {
      await announce(tx, actor, 'leave approved', { accountId: leave.accountId, from: leave.startsOn, to: leave.endsOn });
    }
    await tx.update(leaves).set({ status, answer, answeredBy: actor.accountId }).where(eq(leaves.id, id));
    record(tx, actor, {
      action: 'Answer leave',
      subject: 'Leave',
      subjectId: id,
      summary: `The leave of ${member.name} from ${leave.startsOn} was ${status}`,
      before: { status: leave.status },
      after: { status },
    });
    await announce(tx, actor, 'leave answered', { accountId: leave.accountId, from: leave.startsOn, to: leave.endsOn, approved: status === 'approved', answer });
  });
}
