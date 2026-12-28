import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import * as catalog from '@/modules/catalog';
import {
  addService, addServiceTask, editService, findPublishedService, findService, listPublishedServices, listServices, publishService,
  removeServiceTask, serviceById, servicesByIds, standardTasks,
} from '@/modules/catalog';
import { database } from '@/platform/database';
import { attackActions, fitsText, madeUpId } from '../support/attacks';
import { addTrip, serviceDetails } from '../support/shop';
import { addPerson, one, outcomeOf, refusalOf, whileChanging } from '../support/world';

const texts = { name: fitsText(100), place: fitsText(80), summary: fitsText(200), description: fitsText(4000), title: fitsText(120) };
const amount = (value: unknown) => value === '1.5' || value === '99999999999999999999999';
const accepts = { ...texts, price: amount, documents: (value: unknown) => value === '' };
const task = async () => ({ serviceId: await addTrip(), kind: 'reservation', title: 'Book the boat', daysBefore: '20' });

async function addTask(): Promise<{ taskId: number }> {
  await addServiceTask(await addPerson('manager'), await task());
  return { taskId: Number((await one<{ id: string }>(sql`SELECT max(id) AS id FROM service_tasks`)).id) };
}

attackActions(
  'catalog',
  catalog,
  {
    listServices: { run: listServices, who: ['manager', 'travel_staff'], good: () => ({}), changes: [] },
    findService: {
      run: (actor, input: { serviceId: unknown }) => findService(actor, input.serviceId),
      who: ['manager', 'travel_staff'],
      good: async () => ({ serviceId: await addTrip() }),
      changes: [],
      accepts: { serviceId: madeUpId },
    },
    addService: {
      run: addService,
      who: ['manager'],
      good: () => ({ ...serviceDetails(), kind: 'scheduled' }),
      changes: ['services'],
      accepts: { ...accepts, documents: (value) => value === undefined || value === '' || (Array.isArray(value) && value.length === 0) },
    },
    editService: {
      run: editService,
      who: ['manager'],
      good: async () => ({ ...serviceDetails(), serviceId: await addTrip() }),
      changes: ['services'],
      accepts: { ...accepts, documents: (value) => value === undefined || value === '' || (Array.isArray(value) && value.length === 0) },
    },
    publishService: { run: publishService, who: ['manager'], good: async () => ({ serviceId: await addTrip(), published: 'no' }), changes: ['services'] },
    addServiceTask: { run: addServiceTask, who: ['manager'], good: task, changes: ['service_tasks'], accepts: { ...texts, daysBefore: (value) => value === '0' || value === 0 } },
    removeServiceTask: { run: removeServiceTask, who: ['manager'], good: addTask, changes: ['service_tasks'] },
  },
  ['findPublishedService', 'listPublishedServices', 'publishedServices', 'serviceById', 'servicesByIds', 'standardTasks'],
);

describe('services', () => {
  it('are seen by visitors only while they are published', async () => {
    const manager = await addPerson('manager');
    const serviceId = await addService(manager, { ...serviceDetails(), kind: 'scheduled' });
    expect(await findPublishedService(serviceId)).toBeNull();
    expect((await listPublishedServices()).some(({ id }) => id === serviceId)).toBe(false);
    await publishService(manager, { serviceId, published: 'yes' });
    expect((await outcomeOf(() => publishService(manager, { serviceId, published: 'yes' }))).changed).toEqual([]);
    expect((await findPublishedService(String(serviceId)))?.id).toBe(serviceId);
    expect((await listPublishedServices()).some(({ id }) => id === serviceId)).toBe(true);
    await refusalOf(() => findPublishedService('x'));
  });

  it('on request have no price, and the others always have one', async () => {
    const manager = await addPerson('manager');
    expect(await refusalOf(() => addService(manager, { ...serviceDetails('on_request'), price: '500', kind: 'on_request' }))).toMatch(/each quotation/);
    const serviceId = await addService(manager, { ...serviceDetails('on_request'), kind: 'on_request' });
    expect(await refusalOf(() => editService(manager, { ...serviceDetails('scheduled'), serviceId }))).toMatch(/each quotation/);
    for (const price of ['', '0', '0.99', '1000000.01', '-5', '1,00', '1.234', '1e5']) {
      expect(await refusalOf(() => addService(manager, { ...serviceDetails(), price, kind: 'any_date' })), price).toMatch(/price/);
    }
  });

  it('keep their kind and stay hidden when they are edited', async () => {
    const manager = await addPerson('manager');
    const serviceId = await addService(manager, { ...serviceDetails(), kind: 'scheduled' });
    await editService(manager, { ...serviceDetails(), serviceId, kind: 'any_date', published: 'yes' } as never);
    expect((await findService(manager, serviceId))?.service).toMatchObject({ kind: 'scheduled', published: false });
  });

  it('have different names', async () => {
    const manager = await addPerson('manager');
    const first = serviceDetails();
    await addService(manager, { ...first, kind: 'scheduled' });
    const serviceId = await addTrip();
    expect(await refusalOf(() => addService(manager, { ...first, kind: 'any_date' }))).toMatch(/already has this name/);
    expect(await refusalOf(() => editService(manager, { ...serviceDetails(), name: first.name, serviceId }))).toMatch(/already has this name/);
  });

  it('list the documents a traveler needs, without repeats or made-up ones', async () => {
    const manager = await addPerson('manager');
    const good = { ...serviceDetails(), kind: 'scheduled' };
    const serviceId = await addService(manager, { ...good, documents: ['visa', 'passport'] });
    expect((await serviceById(database(), serviceId)).documents).toEqual(['passport', 'visa']);
    for (const documents of [['passport', 'passport'], ['ticket'], 'ticket', [['visa']]]) {
      expect(await refusalOf(() => addService(manager, { ...good, documents }))).toMatch(/from the list/);
    }
  });

  it('have up to thirty standard tasks, also when two are added at once', async () => {
    const manager = await addPerson('manager');
    const input = await task();
    for (let count = 0; count < 29; count += 1) await addServiceTask(manager, input);
    const both = await Promise.allSettled([addServiceTask(manager, input), addServiceTask(manager, input)]);
    expect(both.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    expect(await standardTasks(database(), input.serviceId)).toHaveLength(30);
  });

  it('wait for an edit that is already going on', async () => {
    const manager = await addPerson('manager');
    const serviceId = await addTrip();
    await whileChanging(sql`UPDATE services SET days = 9 WHERE id = ${serviceId}`, () => editService(manager, { ...serviceDetails(), serviceId, days: '9' }));
    const { changes } = await one<{ changes: string }>(sql`SELECT changes FROM audit_entries ORDER BY id DESC LIMIT 1`);
    expect(changes).not.toContain('"days"');
  });

  it('can be asked for by other modules', async () => {
    const serviceId = await addTrip();
    expect((await servicesByIds(database(), [serviceId])).get(serviceId)?.place).toBe('Siargao');
    expect((await servicesByIds(database(), [])).size).toBe(0);
    await refusalOf(() => serviceById(database(), 999_999));
  });
});
