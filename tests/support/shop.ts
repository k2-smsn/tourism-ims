import { addService, publishService, type ServiceKind } from '@/modules/catalog';
import { addDeparture, assignGuide } from '@/modules/departures';
import { addDays, today } from '@/platform/clock';
import { addPerson, type TestPerson } from './world';

// Things to sell, made through the modules that own them.

let number = 0;
let planner: Promise<TestPerson> | undefined;
export const manager = () => (planner ??= addPerson('manager'));

export const comingDay = (days: number) => addDays(today(), days);

export const serviceDetails = (kind: ServiceKind = 'scheduled') => ({
  name: `Island days ${(number += 1)}`,
  place: 'Siargao',
  scene: 'beach',
  summary: 'Four slow days by the sea.',
  description: 'Boats in the morning.\nNothing in the afternoon.',
  days: '4',
  price: kind === 'on_request' ? '' : '10,000.00',
  downPaymentPercent: '30',
  documents: [] as string[],
});

export async function addTrip(kind: ServiceKind = 'scheduled', changes: Partial<ReturnType<typeof serviceDetails>> = {}): Promise<number> {
  const serviceId = await addService(await manager(), { ...serviceDetails(kind), kind, ...changes });
  await publishService(await manager(), { serviceId, published: 'yes' });
  return serviceId;
}

export async function addTour(options: { inDays?: number; seats?: number; guide?: TestPerson; days?: string; serviceId?: number } = {}): Promise<number> {
  const { inDays = 60, seats = 10, guide, days = '4' } = options;
  const serviceId = options.serviceId ?? (await addTrip('scheduled', { days }));
  const departureId = await addDeparture(await manager(), { serviceId, startsOn: comingDay(inDays), seats });
  if (guide) await assignGuide(await manager(), { departureId, guideId: guide.accountId });
  return departureId;
}
