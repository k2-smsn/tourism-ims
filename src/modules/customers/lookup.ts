import { eq, ilike, inArray } from 'drizzle-orm';
import type { Actor } from '@/modules/access';
import type { Change, Queries } from '@/platform/database';
import { containing } from '@/platform/lists';
import { Refusal } from '@/platform/refusal';
import { customers, type Customer } from './tables';

// WHAT OTHER MODULES MAY ASK
// These functions do not check the person. The module that asks has done that.

export async function customersByIds(from: Queries, ids: number[]): Promise<Map<number, Customer>> {
  if (ids.length === 0) return new Map();
  const rows = await from.select().from(customers).where(inArray(customers.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

// The numbers of the customers whose name fits a search.
export async function customerIdsNamed(from: Queries, search: string): Promise<number[]> {
  const rows = await from.select({ id: customers.id }).from(customers).where(ilike(customers.name, containing(search)));
  return rows.map((row) => row.id);
}

// The customer behind a signed-in account.
export async function customerOf(from: Queries, actor: Actor): Promise<Customer> {
  const [customer] = await from.select().from(customers).where(eq(customers.accountId, actor.accountId));
  if (!customer) throw new Refusal('This is only for customers.');
  return customer;
}

// Holds a customer until the change is saved, so limits for each customer are counted one request at a time.
export async function lockCustomer(tx: Change, id: number): Promise<Customer> {
  const [customer] = await tx.select().from(customers).where(eq(customers.id, id)).for('update');
  if (!customer) throw new Refusal('That customer does not exist.');
  return customer;
}
