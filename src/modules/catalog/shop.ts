import { and, asc, eq, inArray } from 'drizzle-orm';
import { database, type Queries } from '@/platform/database';
import { readId } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import { services, serviceTasks, type Service, type ServiceTask } from './tables';

// WHAT EVERYBODY SEES

export async function listPublishedServices(): Promise<Service[]> {
  return publishedServices(database());
}

export async function findPublishedService(serviceId: unknown): Promise<Service | null> {
  const [service] = await database().select().from(services).where(and(eq(services.id, readId(serviceId, 'a trip')), eq(services.published, true)));
  return service ?? null;
}

// WHAT OTHER MODULES MAY ASK

export async function publishedServices(from: Queries): Promise<Service[]> {
  return from.select().from(services).where(eq(services.published, true)).orderBy(asc(services.name));
}

export async function servicesByIds(from: Queries, ids: number[]): Promise<Map<number, Service>> {
  if (ids.length === 0) return new Map();
  const rows = await from.select().from(services).where(inArray(services.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function serviceById(from: Queries, id: number): Promise<Service> {
  const [service] = await from.select().from(services).where(eq(services.id, id));
  if (!service) throw new Refusal('That service does not exist.');
  return service;
}

export async function standardTasks(from: Queries, serviceId: number): Promise<ServiceTask[]> {
  return from.select().from(serviceTasks).where(eq(serviceTasks.serviceId, serviceId)).orderBy(asc(serviceTasks.id));
}
