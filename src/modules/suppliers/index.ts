import { and, asc, count, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { bigint, boolean, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { change, database, isDuplicate, type Queries } from '@/platform/database';
import { optional, readChoice, readEmail, readId, readLines, readPersonName, readPhone, readText } from '@/platform/input';
import { containing, pageOf, type Pages } from '@/platform/lists';
import { Refusal } from '@/platform/refusal';

// Says with whom the agency reserves rooms, boats and everything else. A supplier is closed and never deleted, because
// old reservations still name it.

export const SUPPLIER_KINDS = ['transport', 'rooms', 'activity', 'food', 'other'] as const;
export type SupplierKind = (typeof SUPPLIER_KINDS)[number];

const suppliers = pgTable('suppliers', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  kind: pgEnum('supplier_kind', SUPPLIER_KINDS)().notNull(),
  contact: text(),
  phone: text(),
  email: text(),
  note: text(),
  active: boolean().notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Supplier = typeof suppliers.$inferSelect;

// READING

export async function listSuppliers(actor: Actor, filter: { search?: string; page?: number }): Promise<Pages & { suppliers: Supplier[] }> {
  requirePermission(actor, 'suppliers.view');
  const like = filter.search ? containing(filter.search) : undefined;
  const where = like ? or(ilike(suppliers.name, like), ilike(suppliers.contact, like)) : undefined;
  const [found] = await database().select({ total: count() }).from(suppliers).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await database().select().from(suppliers).where(where).orderBy(desc(suppliers.active), asc(suppliers.name)).limit(limit).offset(offset);
  return { ...place, suppliers: rows };
}

export async function findSupplier(actor: Actor, supplierId: unknown): Promise<Supplier | null> {
  requirePermission(actor, 'suppliers.view');
  const [supplier] = await database().select().from(suppliers).where(eq(suppliers.id, readId(supplierId, 'a supplier')));
  return supplier ?? null;
}

// WHAT OTHER MODULES MAY ASK

export async function suppliersByIds(from: Queries, ids: (number | null)[]): Promise<Map<number, Supplier>> {
  const known = ids.filter((id) => id !== null);
  if (known.length === 0) return new Map();
  const rows = await from.select().from(suppliers).where(inArray(suppliers.id, known));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function openSuppliers(from: Queries): Promise<Supplier[]> {
  return from.select().from(suppliers).where(eq(suppliers.active, true)).orderBy(asc(suppliers.name));
}

export async function openSupplier(from: Queries, id: number): Promise<Supplier> {
  const [supplier] = await from.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.active, true)));
  if (!supplier) throw new Refusal('Choose a supplier that is open.', 'supplierId');
  return supplier;
}

// CHANGING

interface Details {
  name: unknown;
  kind: unknown;
  contact: unknown;
  phone: unknown;
  email: unknown;
  note: unknown;
}

const readDetails = (input: Details) => ({
  name: readText(input.name, 'name', 'name', 120),
  kind: readChoice(input.kind, SUPPLIER_KINDS, 'kind', 'kind'),
  contact: optional(input.contact, (value) => readPersonName(value, 'contact', 'name of the contact')),
  phone: optional(input.phone, readPhone),
  email: optional(input.email, readEmail),
  note: optional(input.note, (value) => readLines(value, 'note', 'note', 1000)),
});

async function withFreeName<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal('A supplier with this name exists already.', 'name');
    throw error;
  }
}

export async function addSupplier(actor: Actor, input: Details): Promise<number> {
  requirePermission(actor, 'suppliers.manage');
  const details = readDetails(input);
  return withFreeName(() =>
    change(async (tx) => {
      const [supplier] = await tx.insert(suppliers).values(details).returning();
      if (!supplier) throw new Error('The supplier was not saved.');
      record(tx, actor, { action: 'Add supplier', subject: 'Suppliers', subjectId: supplier.id, summary: supplier.name });
      return supplier.id;
    }),
  );
}

export async function editSupplier(actor: Actor, input: Details & { supplierId: unknown }): Promise<void> {
  requirePermission(actor, 'suppliers.manage');
  const id = readId(input.supplierId, 'a supplier');
  const details = readDetails(input);
  await withFreeName(() =>
    change(async (tx) => {
      const [before] = await tx.select().from(suppliers).where(eq(suppliers.id, id)).for('update');
      if (!before) throw new Refusal('That supplier does not exist.');
      await tx.update(suppliers).set(details).where(eq(suppliers.id, id));
      const { name, kind, contact, phone, email, note } = before;
      record(tx, actor, {
        action: 'Edit supplier',
        subject: 'Suppliers',
        subjectId: id,
        summary: details.name,
        before: { name, kind, contact, phone, email, note },
        after: details,
      });
    }),
  );
}

export async function setSupplierOpen(actor: Actor, input: { supplierId: unknown; open: unknown }): Promise<void> {
  requirePermission(actor, 'suppliers.manage');
  const id = readId(input.supplierId, 'a supplier');
  const active = readChoice(input.open, ['yes', 'no'], 'open', 'answer') === 'yes';
  await change(async (tx) => {
    const [supplier] = await tx.update(suppliers).set({ active }).where(and(eq(suppliers.id, id), eq(suppliers.active, !active))).returning();
    if (!supplier) throw new Refusal(`That supplier is already ${active ? 'open' : 'closed'}, or does not exist.`);
    record(tx, actor, { action: active ? 'Open supplier' : 'Close supplier', subject: 'Suppliers', subjectId: id, summary: supplier.name });
  });
}
