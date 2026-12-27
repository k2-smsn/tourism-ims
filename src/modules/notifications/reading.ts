import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { requirePermission, STAFF_ROLES, type Actor, type Permission, type Role } from '@/modules/access';
import { waitingAppointments } from '@/modules/appointments';
import { record } from '@/modules/audit';
import { waitingRefunds } from '@/modules/billing';
import { waitingRequests } from '@/modules/bookings';
import { waitingLeave } from '@/modules/employees';
import { staffMembers } from '@/modules/identity';
import { waitingOrders } from '@/modules/orders';
import { waitingProofs } from '@/modules/payment-proofs';
import { waitingQuotations } from '@/modules/quotations';
import { clock } from '@/platform/clock';
import { change, database, type Queries } from '@/platform/database';
import { readChoice, readId, readLines, readText } from '@/platform/input';
import { pageOf, type Pages } from '@/platform/lists';
import { Refusal } from '@/platform/refusal';
import { tellStaff } from './sending';
import { notifications, type Notification } from './tables';

// OWN MESSAGES
// Everybody who is signed in reads their own messages, and nobody reads those of somebody else.

export type MessageView = Pick<Notification, 'id' | 'title' | 'text' | 'path' | 'readAt' | 'createdAt'>;

export async function listMessages(actor: Actor, filter: { page?: number }): Promise<Pages & { messages: MessageView[]; unread: number }> {
  const from = database();
  const own = eq(notifications.accountId, actor.accountId);
  const [found] = await from.select({ total: count() }).from(notifications).where(own);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const { id, title, text, path, readAt, createdAt } = notifications;
  const messages = await from.select({ id, title, text, path, readAt, createdAt }).from(notifications).where(own).orderBy(desc(id)).limit(limit).offset(offset);
  return { ...place, messages, unread: await unreadOf(from, actor) };
}

async function unreadOf(from: Queries, actor: Actor): Promise<number> {
  const [found] = await from
    .select({ total: count() })
    .from(notifications)
    .where(and(eq(notifications.accountId, actor.accountId), isNull(notifications.readAt)));
  return found?.total ?? 0;
}

// Marks one message as read, and gives the page that it is about.
export async function openMessage(actor: Actor, input: { messageId: unknown }): Promise<string> {
  const id = readId(input.messageId, 'a message');
  const [message] = await database()
    .update(notifications)
    .set({ readAt: clock.now() })
    .where(and(eq(notifications.id, id), eq(notifications.accountId, actor.accountId)))
    .returning();
  if (!message) throw new Refusal('That message does not exist.');
  return message.path ?? '/messages';
}

export async function readAllMessages(actor: Actor): Promise<void> {
  await database()
    .update(notifications)
    .set({ readAt: clock.now() })
    .where(and(eq(notifications.accountId, actor.accountId), isNull(notifications.readAt)));
}

// ANNOUNCEMENTS

export const AUDIENCES = ['everybody', 'customers', 'staff'] as const;

// Written into the messages of each person who can sign in. It is not emailed, because nobody asked for such emails.
export async function sendAnnouncement(actor: Actor, input: { audience: unknown; title: unknown; text: unknown }): Promise<number> {
  requirePermission(actor, 'announcements.send');
  const audience = readChoice(input.audience, AUDIENCES, 'audience', 'group of people');
  const title = readText(input.title, 'title', 'title', 120);
  const text = readLines(input.text, 'text', 'text', 2000);
  const roles: Record<(typeof AUDIENCES)[number], readonly Role[]> = { everybody: ['customer', ...STAFF_ROLES], customers: ['customer'], staff: STAFF_ROLES };
  return change(async (tx) => {
    const people = (await staffMembers(tx, roles[audience])).filter((person) => person.status === 'active');
    if (people.length === 0) throw new Refusal('There is nobody to read it.', 'audience');
    await tellStaff(tx, people.map((person) => person.accountId), { title, text });
    record(tx, actor, { action: 'Send announcement', subject: 'Messages', summary: `To ${audience}: ${title}` });
    return people.length;
  });
}

// WORK THAT WAITS
// Work that any colleague can take is shown as a number and not as a message, so it is gone for everybody when one of
// them has done it.

const waitingWork = {
  quotations: { needs: 'quotations.manage', count: waitingQuotations },
  requests: { needs: 'bookings.manage', count: waitingRequests },
  appointments: { needs: 'appointments.manage', count: waitingAppointments },
  payments: { needs: 'payments.check', count: waitingProofs },
  refunds: { needs: 'invoices.manage', count: waitingRefunds },
  orders: { needs: 'orders.assign', count: waitingOrders },
  leave: { needs: 'leave.answer', count: waitingLeave },
} satisfies Record<string, { needs: Permission; count: (from: Queries) => Promise<number> }>;

export type Waiting = Partial<Record<keyof typeof waitingWork | 'messages', number>>;

export async function whatWaits(actor: Actor): Promise<Waiting> {
  const from = database();
  const own = Object.entries(waitingWork).filter(([, { needs }]) => actor.permissions.has(needs));
  const counted = await Promise.all(own.map(async ([name, work]) => [name, await work.count(from)] as const));
  return { ...Object.fromEntries(counted), messages: await unreadOf(from, actor) };
}
