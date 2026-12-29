import { eq, ilike, inArray, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Actor } from '@/modules/access';
import { closedAccounts } from '@/modules/identity';
import type { Change, Queries } from '@/platform/database';
import { containing } from '@/platform/lists';
import { Refusal } from '@/platform/refusal';
import { customers, type Customer, type CustomerRow } from './tables';

// The one place that says who is online.
export async function withOnline(from: Queries, rows: CustomerRow[]): Promise<Customer[]> {
  const closed = await closedAccounts(from, rows.map((row) => row.accountId));
  return rows.map((row) => ({ ...row, online: row.accountId !== null && !closed.has(row.accountId) }));
}

// WHAT OTHER MODULES MAY ASK
// These functions do not check the person. The module that asks has done that.

export async function customersByIds(from: Queries, ids: number[]): Promise<Map<number, Customer>> {
  if (ids.length === 0) return new Map();
  const rows = await withOnline(from, await from.select().from(customers).where(inArray(customers.id, ids)));
  return new Map(rows.map((row) => [row.id, row]));
}

// Says in a query that a record belongs to a customer whose name fits a search. The database compares them itself, so any
// number of customers can fit.
export function ofCustomerNamed(from: Queries, customerId: AnyPgColumn, search: string): SQL {
  return inArray(customerId, from.select({ id: customers.id }).from(customers).where(ilike(customers.name, containing(search))));
}

// The customer behind a signed-in account.
export async function customerOf(from: Queries, actor: Actor): Promise<CustomerRow> {
  const [customer] = await from.select().from(customers).where(eq(customers.accountId, actor.accountId));
  if (!customer) throw new Refusal('This is only for customers.');
  return customer;
}

// Holds a customer until the change is saved, so limits for each customer are counted one request at a time.
export async function lockCustomer(tx: Change, id: number): Promise<CustomerRow> {
  const [customer] = await tx.select().from(customers).where(eq(customers.id, id)).for('update');
  if (!customer) throw new Refusal('That customer does not exist.');
  return customer;
}
