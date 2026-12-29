import { and, asc, eq, inArray } from 'drizzle-orm';
import { roleNames, STAFF_ROLES, type Role } from '@/modules/access';
import type { Change, Queries } from '@/platform/database';
import { Refusal } from '@/platform/refusal';
import { accounts } from './tables';

// WHAT OTHER MODULES MAY ASK
// These functions do not check the person. The module that asks has done that.

export interface StaffMember {
  accountId: number;
  name: string;
  role: Role;
  status: 'invited' | 'active' | 'inactive';
}

const shown = { accountId: accounts.id, name: accounts.name, role: accounts.role, status: accounts.status };

export async function staffMembers(from: Queries, roles: readonly Role[] = STAFF_ROLES): Promise<StaffMember[]> {
  return from
    .select(shown)
    .from(accounts)
    .where(and(inArray(accounts.role, [...roles]), inArray(accounts.status, ['active', 'invited'])))
    .orderBy(asc(accounts.name), asc(accounts.id));
}

// Which of these accounts are closed.
export async function closedAccounts(from: Queries, ids: (number | null)[]): Promise<Set<number>> {
  const known = ids.filter((id) => id !== null);
  if (known.length === 0) return new Set();
  const rows = await from.select({ id: accounts.id }).from(accounts).where(and(inArray(accounts.id, known), eq(accounts.status, 'inactive')));
  return new Set(rows.map((row) => row.id));
}

export async function accountNames(from: Queries, ids: (number | null)[]): Promise<Map<number, string>> {
  const known = ids.filter((id) => id !== null);
  if (known.length === 0) return new Map();
  const rows = await from.select(shown).from(accounts).where(inArray(accounts.id, known));
  return new Map(rows.map((row) => [row.accountId, row.name]));
}

// Holds a member of staff until the change is saved, so nobody closes the account or approves leave while work is given
// to them. Refuses when they cannot do the work of this role. The lock leaves room for records that only point to the
// account, such as a message, because waiting for those could block both sides.
export async function lockStaffMember(tx: Change, accountId: number, role?: Role): Promise<StaffMember> {
  const [member] = await tx.select(shown).from(accounts).where(eq(accounts.id, accountId)).for('no key update');
  if (!member || (role && (member.role !== role || member.status !== 'active'))) {
    throw new Refusal(`Choose somebody who works here${role ? ` as ${roleNames[role].toLowerCase()}` : ''}.`);
  }
  return member;
}
