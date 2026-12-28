import { and, asc, count, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { requirePermission, roleNames, ROLES, STAFF_ROLES, type Actor, type Role } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { change, database, isDuplicate, type Change } from '@/platform/database';
import { readChoice, readEmail, readId, readPersonName } from '@/platform/input';
import { containing, pageOf, type Pages } from '@/platform/lists';
import { Refusal } from '@/platform/refusal';
import { closeLinks, savePasswordLink, sendOrSay } from './links';
import { closeSessions } from './sessions';
import { accounts } from './tables';

type Account = typeof accounts.$inferSelect;
export type AccountStatus = Account['status'];
export type AccountView = Pick<Account, 'id' | 'email' | 'name' | 'role' | 'status' | 'lastSignInAt' | 'createdAt'>;

const shown = {
  id: accounts.id,
  email: accounts.email,
  name: accounts.name,
  role: accounts.role,
  status: accounts.status,
  lastSignInAt: accounts.lastSignInAt,
  createdAt: accounts.createdAt,
};

export const ACCOUNT_STATUSES = ['invited', 'active', 'inactive'] as const;

// READING

// A filter that is not in the list shows nothing, so a mistyped address never looks like "no filter".
export async function listAccounts(
  actor: Actor,
  filter: { search?: string; role?: string; status?: string; page?: number },
): Promise<Pages & { accounts: AccountView[] }> {
  requirePermission(actor, 'accounts.manage');
  const conditions: (SQL | undefined)[] = [];
  if (filter.role) conditions.push(inArray(accounts.role, ROLES.filter((role) => role === filter.role)));
  if (filter.status) {
    conditions.push(inArray(accounts.status, ACCOUNT_STATUSES.filter((status) => status === filter.status)));
  }
  if (filter.search) {
    const text = containing(filter.search);
    conditions.push(or(ilike(accounts.name, text), ilike(accounts.email, text)));
  }
  const where = and(...conditions);
  const [found] = await database().select({ total: count() }).from(accounts).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await database()
    .select(shown)
    .from(accounts)
    .where(where)
    .orderBy(asc(accounts.name), asc(accounts.id))
    .limit(limit)
    .offset(offset);
  return { accounts: rows, ...place };
}

export async function findAccount(actor: Actor, accountId: unknown): Promise<AccountView | null> {
  requirePermission(actor, 'accounts.manage');
  const [account] = await database().select(shown).from(accounts).where(eq(accounts.id, readId(accountId, 'an account')));
  return account ?? null;
}

// CHANGING

export async function inviteStaff(actor: Actor, input: { name: unknown; email: unknown; role: unknown }): Promise<number> {
  requirePermission(actor, 'accounts.manage');
  const name = readPersonName(input.name, 'name');
  const email = readEmail(input.email);
  const role = readChoice(input.role, STAFF_ROLES, 'role', 'role');
  const { accountId, mail } = await saveInvitation(actor, { name, email, role });
  await sendOrSay(mail, 'The account is saved, but the invitation could not be sent. Open the account and send a password link later.');
  return accountId;
}

async function saveInvitation(actor: Parameters<typeof record>[1], person: { name: string; email: string; role: Role }) {
  try {
    return await change(async (tx) => {
      const [account] = await tx.insert(accounts).values({ ...person, status: 'invited' }).returning();
      if (!account) throw new Error('The account was not saved.');
      record(tx, actor, {
        action: 'Invite',
        subject: 'Accounts',
        subjectId: account.id,
        summary: `${account.name} was invited as ${roleNames[account.role]}`,
      });
      return { accountId: account.id, mail: await savePasswordLink(tx, account) };
    });
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('Another account already uses this email.', 'email');
    throw error;
  }
}

// Makes the very first account of an empty system and returns the text of its email.
export async function inviteFirstAdministrator(input: { name: string; email: string }): Promise<string> {
  const person = { name: readPersonName(input.name, 'name'), email: readEmail(input.email), role: 'administrator' as const };
  const [existing] = await database().select().from(accounts).where(eq(accounts.role, 'administrator')).limit(1);
  if (existing) throw new Refusal('There is already an administrator. They can invite others.');
  const { mail } = await saveInvitation({ accountId: null, name: 'Setup', role: 'system', address: null }, person);
  return mail.text;
}

// Runs one change on the account of somebody else. Both accounts are locked in the order of their numbers, and the
// administrator is checked again, so two administrators cannot close each other at the same moment.
async function changeAccount<Result>(
  actor: Actor,
  accountId: unknown,
  work: (tx: Change, account: Account) => Promise<Result>,
): Promise<Result> {
  requirePermission(actor, 'accounts.manage');
  const id = readId(accountId, 'an account');
  if (id === actor.accountId) throw new Refusal('Another administrator has to change your account.');
  return change(async (tx) => {
    const rows = await tx
      .select()
      .from(accounts)
      .where(inArray(accounts.id, [id, actor.accountId]))
      .orderBy(asc(accounts.id))
      .for('update');
    const self = rows.find((row) => row.id === actor.accountId);
    if (self?.status !== 'active' || self.role !== actor.role) throw new Refusal('Your own account was just changed.');
    const account = rows.find((row) => row.id === id);
    if (!account) throw new Refusal('That account does not exist.');
    return work(tx, account);
  });
}

export async function sendPasswordLink(actor: Actor, input: { accountId: unknown }): Promise<void> {
  const mail = await changeAccount(actor, input.accountId, async (tx, account) => {
    if (account.status === 'inactive') throw new Refusal('Open the account again before sending a link.');
    record(tx, actor, {
      action: 'Send password link',
      subject: 'Accounts',
      subjectId: account.id,
      summary: `A password link was sent to ${account.name}`,
    });
    return savePasswordLink(tx, account);
  });
  await sendOrSay(mail, 'The email could not be sent. Please try again later.');
}

export async function changeRole(actor: Actor, input: { accountId: unknown; role: unknown }): Promise<void> {
  const role = readChoice(input.role, STAFF_ROLES, 'role', 'role');
  await changeAccount(actor, input.accountId, async (tx, account) => {
    if (account.role === 'customer') throw new Refusal('A customer account cannot become a staff account.');
    if (account.role === role) throw new Refusal(`This account already has the role ${roleNames[role]}.`, 'role');
    await announce(tx, actor, 'staff leaves role', { accountId: account.id, name: account.name, role: account.role });
    await tx.update(accounts).set({ role }).where(eq(accounts.id, account.id));
    record(tx, actor, {
      action: 'Change role',
      subject: 'Accounts',
      subjectId: account.id,
      summary: `The role of ${account.name} changed`,
      before: { role: account.role },
      after: { role },
    });
  });
}

// Closing also ends every session and every open link, so nothing that was sent before still works.
export async function closeAccount(actor: Actor, input: { accountId: unknown }): Promise<void> {
  await changeAccount(actor, input.accountId, async (tx, account) => {
    if (account.status === 'inactive') throw new Refusal('This account is already closed.');
    await announce(tx, actor, 'staff leaves role', { accountId: account.id, name: account.name, role: account.role });
    await tx.update(accounts).set({ status: 'inactive' }).where(eq(accounts.id, account.id));
    await closeSessions(tx, account.id);
    await closeLinks(tx, account.email);
    record(tx, actor, {
      action: 'Close account',
      subject: 'Accounts',
      subjectId: account.id,
      summary: `The account of ${account.name} was closed`,
      before: { status: account.status },
      after: { status: 'inactive' },
    });
  });
}

// Somebody who never chose a password is invited again.
export async function reopenAccount(actor: Actor, input: { accountId: unknown }): Promise<void> {
  await changeAccount(actor, input.accountId, async (tx, account) => {
    if (account.status !== 'inactive') throw new Refusal('This account is already open.');
    const status = account.passwordHash ? 'active' : 'invited';
    await tx.update(accounts).set({ status }).where(eq(accounts.id, account.id));
    record(tx, actor, {
      action: 'Open account',
      subject: 'Accounts',
      subjectId: account.id,
      summary: `The account of ${account.name} was opened again`,
      before: { status: account.status },
      after: { status },
    });
  });
}
