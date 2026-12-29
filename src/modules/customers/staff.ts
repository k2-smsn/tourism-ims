import { asc, count, eq, ilike, or } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { renameAccount } from '@/modules/identity';
import { change, database, isDuplicate } from '@/platform/database';
import { optional, readEmail, readId, readLines, readPersonName, readPhone, readText } from '@/platform/input';
import { containing, pageOf, type Pages } from '@/platform/lists';
import { Refusal } from '@/platform/refusal';
import { withOnline } from './lookup';
import { customers, type Customer } from './tables';

// READING

export async function listCustomers(
  actor: Actor,
  filter: { search?: string; page?: number },
): Promise<Pages & { customers: Customer[] }> {
  requirePermission(actor, 'customers.view');
  const text = filter.search ? containing(filter.search) : null;
  const where = text ? or(ilike(customers.name, text), ilike(customers.email, text), ilike(customers.phone, text)) : undefined;
  const [found] = await database().select({ total: count() }).from(customers).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await database()
    .select()
    .from(customers)
    .where(where)
    .orderBy(asc(customers.name), asc(customers.id))
    .limit(limit)
    .offset(offset);
  return { customers: await withOnline(database(), rows), ...place };
}

export async function findCustomer(actor: Actor, customerId: unknown): Promise<Customer | null> {
  requirePermission(actor, 'customers.view');
  const rows = await database().select().from(customers).where(eq(customers.id, readId(customerId, 'a customer')));
  return (await withOnline(database(), rows))[0] ?? null;
}

// CHANGING

interface Details {
  name: unknown;
  email: unknown;
  phone: unknown;
  address: unknown;
  note: unknown;
}

function readDetails(input: Details) {
  const details = {
    name: readPersonName(input.name, 'name'),
    email: optional(input.email, (value) => readEmail(value)),
    phone: optional(input.phone, (value) => readPhone(value)),
    address: optional(input.address, (value) => readText(value, 'address', 'address', 200)),
    note: optional(input.note, (value) => readLines(value, 'note', 'note', 1000)),
  };
  if (!details.email && !details.phone) throw new Refusal('Enter an email or a phone number, so they can be reached.', 'phone');
  return details;
}

async function withoutDuplicates<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('Another customer already uses this email.', 'email');
    throw error;
  }
}

// Adds somebody who has no account, such as a person who came to the office.
export async function addCustomer(actor: Actor, input: Details): Promise<number> {
  requirePermission(actor, 'customers.manage');
  const details = readDetails(input);
  return withoutDuplicates(() =>
    change(async (tx) => {
      const [customer] = await tx.insert(customers).values(details).returning();
      if (!customer) throw new Error('The customer was not saved.');
      record(tx, actor, {
        action: 'Add customer',
        subject: 'Customers',
        subjectId: customer.id,
        summary: `${customer.name} was added`,
      });
      return customer.id;
    }),
  );
}

export async function editCustomer(actor: Actor, input: Details & { customerId: unknown }): Promise<void> {
  requirePermission(actor, 'customers.manage');
  const id = readId(input.customerId, 'a customer');
  const details = readDetails(input);
  await withoutDuplicates(() =>
    change(async (tx) => {
      const [customer] = await tx.select().from(customers).where(eq(customers.id, id)).for('update');
      if (!customer) throw new Refusal('That customer does not exist.');
      if (customer.accountId && customer.email !== details.email) {
        throw new Refusal('This customer signs in with their email, so it stays as it is.', 'email');
      }
      await tx.update(customers).set(details).where(eq(customers.id, id));
      if (customer.accountId) await renameAccount(tx, customer.accountId, details.name);
      record(tx, actor, {
        action: 'Edit customer',
        subject: 'Customers',
        subjectId: id,
        summary: `The details of ${details.name} were edited`,
        before: { ...customer, createdAt: null },
        after: details,
        hidden: ['address', 'note'],
      });
    }),
  );
}
