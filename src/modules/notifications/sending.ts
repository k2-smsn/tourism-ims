import { and, asc, eq, sql } from 'drizzle-orm';
import type { Person } from '@/modules/audit';
import type { Customer } from '@/modules/customers';
import { staffMembers } from '@/modules/identity';
import { ordersOfBookings } from '@/modules/orders';
import { change, database, type Change } from '@/platform/database';
import { environment } from '@/platform/environment';
import { sendMail } from '@/platform/mail';
import { notifications, type Notification } from './tables';

// WRITING
// A message is saved together with the change it is about, so nobody hears of something that did not happen.

export interface Message {
  title: string;
  text: string;
  path?: string;
  occasion?: string;
}

type Address = Pick<Notification, 'accountId' | 'email'>;

// Gives the number of messages that were new.
async function save(tx: Change, to: Address[], { title, text, path, occasion }: Message): Promise<number> {
  if (to.length === 0) return 0;
  const rows = await tx
    .insert(notifications)
    .values(to.map((address) => ({ ...address, title, text, path, occasion, mailStatus: address.email ? ('waiting' as const) : ('none' as const) })))
    .onConflictDoNothing()
    .returning();
  const mails = rows.filter((row) => row.mailStatus === 'waiting').map((row) => row.id);
  if (mails.length > 0) tx.afterSaving(() => deliver(mails));
  return rows.length;
}

// Staff read their messages in the app.
export async function tellStaff(tx: Change, accountIds: number[], message: Message): Promise<number> {
  return save(tx, accountIds.map((accountId) => ({ accountId, email: null })), message);
}

// Customers get an email too. Somebody whose account is closed gets no link, because they cannot open the page. When
// somebody cannot be reached in either way, the staff who know the trip call them. Travel staff who make a change
// themselves do that without being asked.
export async function tellCustomer(tx: Change, who: Person, customer: Customer, message: Message, bookingId?: number): Promise<number> {
  const { accountId, email, name, phone, online } = customer;
  if (accountId !== null || email !== null) return save(tx, [{ accountId, email }], online ? message : { ...message, path: undefined });
  if (who.role === 'travel_staff') return 0;
  const order = bookingId ? (await ordersOfBookings(tx, [bookingId])).get(bookingId) : undefined;
  const everybody = await staffMembers(tx, ['travel_staff']);
  const callers = order?.assignedTo ? [order.assignedTo] : everybody.filter((member) => member.status === 'active').map((member) => member.accountId);
  return tellStaff(tx, callers, {
    title: `Please call ${name}`,
    text: `${name} has no email. The phone number is ${phone}. The message is: ${message.title}. ${message.text}`,
    path: bookingId ? `/staff/bookings?id=${bookingId}` : `/staff/customers?id=${customer.id}`,
    occasion: message.occasion,
  });
}

// MAILING
// An email goes out after the change is saved. When the mail service is down the message waits for the next try, and the
// change it is about is not lost.

const MOST_TRIES = 5;
const AT_ONCE = 5;

async function deliverOne(id: number): Promise<boolean> {
  return change(async (tx) => {
    // Held while it is being sent, so two runs at the same moment never send it twice.
    const [message] = await tx
      .select()
      .from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.mailStatus, 'waiting')))
      .for('update', { skipLocked: true });
    if (!message?.email) return false;
    // A page needs an account, so somebody without one gets no link.
    const link = message.path && message.accountId ? `\n\n${environment.siteUrl}${message.path}` : '';
    let sent = true;
    try {
      await sendMail({ to: message.email, subject: message.title, text: `${message.text}${link}\n\nIslaya` });
    } catch (error) {
      console.error(`The email of message ${id} was not sent.`, error);
      sent = false;
    }
    const mailTries = message.mailTries + 1;
    const mailStatus = sent ? 'sent' : mailTries >= MOST_TRIES ? 'failed' : 'waiting';
    await tx.update(notifications).set({ mailTries, mailStatus }).where(eq(notifications.id, id));
    return sent;
  });
}

async function deliver(ids: number[]): Promise<number> {
  let sent = 0;
  for (let start = 0; start < ids.length; start += AT_ONCE) {
    const results = await Promise.all(ids.slice(start, start + AT_ONCE).map(deliverOne));
    sent += results.filter(Boolean).length;
  }
  return sent;
}

// Tries again with everything that still waits.
export async function sendWaitingMails(): Promise<number> {
  const rows = await database()
    .select({ id: notifications.id })
    .from(notifications)
    .where(sql`${notifications.mailStatus} = 'waiting'`)
    .orderBy(asc(notifications.id))
    .limit(500);
  return deliver(rows.map((row) => row.id));
}
