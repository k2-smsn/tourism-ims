import { and, count, desc, eq, gt, gte, inArray, lt, lte, type SQL } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { servicesByIds, type Service } from '@/modules/catalog';
import { customerIdsNamed, customerOf, customersByIds, type Customer } from '@/modules/customers';
import { clock, endOf, startOf, type Day } from '@/platform/clock';
import { database, type Queries } from '@/platform/database';
import { readId } from '@/platform/input';
import { pageOf, type Pages } from '@/platform/lists';
import { quotations, type Quotation, type QuotationState } from './tables';

export interface QuotationView extends Omit<Quotation, 'status'> {
  state: QuotationState;
  service: Service;
  customer: Customer;
}

// An offer is good until its last moment. After that it is expired, and only sending it again brings it back.
export function stateOf({ status, validUntil }: Pick<Quotation, 'status' | 'validUntil'>): QuotationState {
  return status === 'sent' && validUntil !== null && validUntil <= clock.now() ? 'expired' : status;
}

function inState(state: string): SQL | undefined {
  if (state === 'sent') return and(eq(quotations.status, 'sent'), gt(quotations.validUntil, clock.now()));
  if (state === 'expired') return and(eq(quotations.status, 'sent'), lte(quotations.validUntil, clock.now()));
  return inArray(quotations.status, (['requested', 'accepted', 'declined'] as const).filter((status) => status === state));
}

async function withDetails(rows: Quotation[]): Promise<QuotationView[]> {
  const services = await servicesByIds(database(), rows.map((row) => row.serviceId));
  const customers = await customersByIds(database(), rows.map((row) => row.customerId));
  return rows.flatMap(({ status, ...row }) => {
    const [service, customer] = [services.get(row.serviceId), customers.get(row.customerId)];
    return service && customer ? [{ ...row, state: stateOf({ status, validUntil: row.validUntil }), service, customer }] : [];
  });
}

export async function listQuotations(
  actor: Actor,
  filter: { search?: string; state?: string; page?: number },
): Promise<Pages & { quotations: QuotationView[] }> {
  requirePermission(actor, 'quotations.view');
  const from = database();
  const where = and(
    filter.state ? inState(filter.state) : undefined,
    filter.search ? inArray(quotations.customerId, await customerIdsNamed(from, filter.search)) : undefined,
  );
  const [found] = await from.select({ total: count() }).from(quotations).where(where);
  const { limit, offset, ...place } = pageOf(found?.total ?? 0, filter.page);
  const rows = await from.select().from(quotations).where(where).orderBy(desc(quotations.id)).limit(limit).offset(offset);
  return { ...place, quotations: await withDetails(rows) };
}

export async function findQuotation(actor: Actor, quotationId: unknown): Promise<QuotationView | null> {
  requirePermission(actor, 'quotations.view');
  const rows = await database().select().from(quotations).where(eq(quotations.id, readId(quotationId, 'a quotation')));
  return (await withDetails(rows))[0] ?? null;
}

export async function listOwnQuotations(actor: Actor): Promise<QuotationView[]> {
  requirePermission(actor, 'trips.own');
  const customer = await customerOf(database(), actor);
  return withDetails(await database().select().from(quotations).where(eq(quotations.customerId, customer.id)).orderBy(desc(quotations.id)));
}

export async function findOwnQuotation(actor: Actor, quotationId: unknown): Promise<QuotationView | null> {
  requirePermission(actor, 'trips.own');
  const id = readId(quotationId, 'a quotation');
  const customer = await customerOf(database(), actor);
  const rows = await database().select().from(quotations).where(and(eq(quotations.id, id), eq(quotations.customerId, customer.id)));
  return (await withDetails(rows))[0] ?? null;
}

export async function waitingQuotations(from: Queries): Promise<number> {
  const [found] = await from.select({ total: count() }).from(quotations).where(inState('requested'));
  return found?.total ?? 0;
}

export async function quotationsAskedBetween(from: Queries, first: Day, last: Day): Promise<{ asked: number; accepted: number }> {
  const asked = and(gte(quotations.createdAt, startOf(first)), lt(quotations.createdAt, endOf(last)));
  const rows = await from.select({ status: quotations.status }).from(quotations).where(asked);
  return { asked: rows.length, accepted: rows.filter((row) => row.status === 'accepted').length };
}
