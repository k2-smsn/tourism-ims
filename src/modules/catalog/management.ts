import { asc, eq } from 'drizzle-orm';
import { requirePermission, type Actor } from '@/modules/access';
import { record } from '@/modules/audit';
import { announce } from '@/modules/events';
import { change, database, isDuplicate, type Change } from '@/platform/database';
import { readChoice, readId, readLines, readMoney, readText, readWhole } from '@/platform/input';
import { Refusal } from '@/platform/refusal';
import {
  DOCUMENTS, SCENES, SERVICE_KINDS, services, serviceTasks, TASK_KINDS, type DocumentKind, type Service, type ServiceKind,
  type ServiceTask,
} from './tables';

// READING

export async function listServices(actor: Actor): Promise<Service[]> {
  requirePermission(actor, 'catalog.view');
  return database().select().from(services).orderBy(asc(services.name));
}

export async function findService(actor: Actor, serviceId: unknown): Promise<{ service: Service; tasks: ServiceTask[] } | null> {
  requirePermission(actor, 'catalog.view');
  const id = readId(serviceId, 'a service');
  const [service] = await database().select().from(services).where(eq(services.id, id));
  if (!service) return null;
  const tasks = await database().select().from(serviceTasks).where(eq(serviceTasks.serviceId, id)).orderBy(asc(serviceTasks.daysBefore), asc(serviceTasks.id));
  return { service, tasks: tasks.reverse() };
}

// CHANGING

interface Details {
  name: unknown;
  place: unknown;
  scene: unknown;
  summary: unknown;
  description: unknown;
  days: unknown;
  price: unknown;
  downPaymentPercent: unknown;
  documents: unknown;
}

function readDocuments(value: unknown): DocumentKind[] {
  const chosen = value === undefined || value === '' ? [] : Array.isArray(value) ? value : [value];
  const known = DOCUMENTS.filter((document) => chosen.includes(document));
  if (known.length !== chosen.length) throw new Refusal('Choose the documents from the list.', 'documents');
  return known;
}

function readDetails(input: Details, kind: ServiceKind) {
  const free = input.price === undefined || input.price === '';
  if (kind === 'on_request' && !free) throw new Refusal('A service on request gets its price in each quotation.', 'price');
  return {
    name: readText(input.name, 'name', 'name', 100),
    place: readText(input.place, 'place', 'place', 80),
    scene: readChoice(input.scene, SCENES, 'scene', 'picture'),
    summary: readText(input.summary, 'summary', 'short text', 200),
    description: readLines(input.description, 'description', 'description', 4000),
    days: readWhole(input.days, 'days', 'days', 1, 60),
    price: kind === 'on_request' ? null : readMoney(input.price, 'price', 'price', 100, 100_000_000),
    downPaymentPercent: readWhole(input.downPaymentPercent, 'downPaymentPercent', 'down payment', 10, 100),
    documents: readDocuments(input.documents),
  };
}

const sameName = 'Another service already has this name.';

// A new service is hidden until it is published, so it can be prepared first.
export async function addService(actor: Actor, input: Details & { kind: unknown }): Promise<number> {
  requirePermission(actor, 'catalog.manage');
  const kind = readChoice(input.kind, SERVICE_KINDS, 'kind', 'kind');
  const details = readDetails(input, kind);
  try {
    return await change(async (tx) => {
      const [service] = await tx.insert(services).values({ ...details, kind, published: false }).returning();
      if (!service) throw new Error('The service was not saved.');
      record(tx, actor, { action: 'Add service', subject: 'Services', subjectId: service.id, summary: `${service.name} was added` });
      return service.id;
    });
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal(sameName, 'name');
    throw error;
  }
}

async function lockService(tx: Change, id: number): Promise<Service> {
  const [service] = await tx.select().from(services).where(eq(services.id, id)).for('update');
  if (!service) throw new Refusal('That service does not exist.');
  return service;
}

// The kind stays, because departures and bookings depend on it. Trips that are already booked keep their price and days.
export async function editService(actor: Actor, input: Details & { serviceId: unknown }): Promise<void> {
  requirePermission(actor, 'catalog.manage');
  const id = readId(input.serviceId, 'a service');
  try {
    await change(async (tx) => {
      const service = await lockService(tx, id);
      const details = readDetails(input, service.kind);
      await tx.update(services).set(details).where(eq(services.id, id));
      const flat = ({ documents, ...rest }: typeof details) => ({ ...rest, documents: documents.join(', ') });
      record(tx, actor, {
        action: 'Edit service',
        subject: 'Services',
        subjectId: id,
        summary: `${details.name} was edited`,
        before: flat(service),
        after: flat(details),
      });
      await announce(tx, actor, 'offer changed', {});
    });
  } catch (error) {
    if (isDuplicate(error)) throw new Refusal(sameName, 'name');
    throw error;
  }
}

export async function publishService(actor: Actor, input: { serviceId: unknown; published: unknown }): Promise<void> {
  requirePermission(actor, 'catalog.manage');
  const id = readId(input.serviceId, 'a service');
  const published = readChoice(input.published, ['yes', 'no'], 'published', 'answer') === 'yes';
  await change(async (tx) => {
    const service = await lockService(tx, id);
    if (service.published === published) return;
    await tx.update(services).set({ published }).where(eq(services.id, id));
    record(tx, actor, {
      action: published ? 'Publish service' : 'Hide service',
      subject: 'Services',
      subjectId: id,
      summary: `${service.name} was ${published ? 'published' : 'hidden'}`,
    });
    await announce(tx, actor, 'offer changed', {});
  });
}

const MOST_TASKS = 30;

export async function addServiceTask(
  actor: Actor,
  input: { serviceId: unknown; kind: unknown; title: unknown; daysBefore: unknown },
): Promise<void> {
  requirePermission(actor, 'catalog.manage');
  const serviceId = readId(input.serviceId, 'a service');
  const task = {
    kind: readChoice(input.kind, TASK_KINDS, 'kind', 'kind of task'),
    title: readText(input.title, 'title', 'task', 120),
    daysBefore: readWhole(input.daysBefore, 'daysBefore', 'days before travel', 0, 180),
  };
  await change(async (tx) => {
    const service = await lockService(tx, serviceId);
    const rows = await tx.select().from(serviceTasks).where(eq(serviceTasks.serviceId, serviceId));
    if (rows.length >= MOST_TASKS) throw new Refusal(`A service can have up to ${MOST_TASKS} standard tasks.`);
    await tx.insert(serviceTasks).values({ ...task, serviceId });
    record(tx, actor, {
      action: 'Add standard task',
      subject: 'Services',
      subjectId: serviceId,
      summary: `${service.name}: ${task.title}`,
    });
  });
}

export async function removeServiceTask(actor: Actor, input: { taskId: unknown }): Promise<void> {
  requirePermission(actor, 'catalog.manage');
  const id = readId(input.taskId, 'a task');
  await change(async (tx) => {
    const [task] = await tx.delete(serviceTasks).where(eq(serviceTasks.id, id)).returning();
    if (!task) throw new Refusal('That task was already removed.');
    record(tx, actor, {
      action: 'Remove standard task',
      subject: 'Services',
      subjectId: task.serviceId,
      summary: task.title,
    });
  });
}
