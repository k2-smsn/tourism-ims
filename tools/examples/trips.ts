import type { Actor } from '@/modules/access';
import { addService, addServiceTask, publishService } from '@/modules/catalog';
import { addDeparture, assignGuide } from '@/modules/departures';
import { addDays, today } from '@/platform/clock';
import type { People } from './people';

type NewService = Parameters<typeof addService>[1];
type Tasks = [kind: 'reservation' | 'preparation', title: string, daysBefore: number][];

const services: { key: string; service: NewService; tasks: Tasks }[] = [
  {
    key: 'siargao',
    service: {
      kind: 'scheduled', name: 'Four days in Siargao', place: 'Siargao, Surigao del Norte', scene: 'beach', days: 4, price: '14,800',
      downPaymentPercent: 30, documents: ['id'],
      summary: 'Three islands, one lagoon and a slow last morning.',
      description:
        'Day one is for arriving. A van waits at the airport, and dinner is by the water.\n\nDay two is the boat: Naked Island, Daku and Guyam, with lunch on the sand.\n\nDay three goes to Sugba Lagoon. Bring something to read, because the tide decides when you come back.\n\nDay four has no plan until the flight.',
    },
    tasks: [
      ['reservation', 'Book the rooms', 30],
      ['reservation', 'Book the island boat', 21],
      ['reservation', 'Book the airport van', 14],
      ['preparation', 'Send the packing list', 10],
      ['preparation', 'Hold the trip briefing', 3],
    ],
  },
  {
    key: 'coron',
    service: {
      kind: 'scheduled', name: 'Coron by boat', place: 'Coron, Palawan', scene: 'sea', days: 5, price: '21,500',
      downPaymentPercent: 40, documents: ['id'],
      summary: 'Five days on the water, with two nights in town.',
      description:
        'You sleep two nights in Coron town and two in a beach camp that the boat brings you to.\n\nThere is time for Kayangan Lake, the Twin Lagoon and one wreck that is shallow enough to see without a tank.',
    },
    tasks: [
      ['reservation', 'Book the boat and crew', 45],
      ['reservation', 'Book the beach camp', 30],
      ['preparation', 'Check the weather and the coast guard notice', 2],
    ],
  },
  {
    key: 'cordillera',
    service: {
      kind: 'any_date', name: 'Cordillera on foot', place: 'Banaue and Batad, Ifugao', scene: 'mountain', days: 3, price: '9,900',
      downPaymentPercent: 30, documents: ['id'],
      summary: 'Rice terraces, two villages and a local guide.',
      description: 'Choose your own days. You walk four to six hours a day, sleep in village homes and eat what the family eats.',
    },
    tasks: [
      ['reservation', 'Book the village homes', 21],
      ['reservation', 'Book the local guide', 21],
      ['preparation', 'Send the walking advice', 7],
    ],
  },
  {
    key: 'hongkong',
    service: {
      kind: 'any_date', name: 'Hong Kong long weekend', place: 'Hong Kong', scene: 'city', days: 4, price: '26,400',
      downPaymentPercent: 50, documents: ['passport'],
      summary: 'A room near the harbour, a transit card and good advice.',
      description: 'You get the room, the transit card and a list of places we would go ourselves. The days are yours.',
    },
    tasks: [
      ['reservation', 'Book the hotel', 30],
      ['reservation', 'Buy the transit cards', 10],
      ['preparation', 'Send the city notes', 7],
    ],
  },
  {
    key: 'private',
    service: {
      kind: 'on_request', name: 'A trip made for you', place: 'Anywhere in Asia', scene: 'temples', days: 5, price: '',
      downPaymentPercent: 30, documents: ['passport'],
      summary: 'Tell us the days, the people and the mood.',
      description: 'For families, schools and offices. Say what you have in mind, and travel staff answer with a plan and a price that stays good for seven days.',
    },
    tasks: [
      ['reservation', 'Book the transport', 30],
      ['reservation', 'Book the rooms', 30],
      ['preparation', 'Send the full plan', 14],
    ],
  },
];

export interface Trips {
  serviceIds: Record<string, number>;
  departureIds: Record<string, number>;
}

export async function addTrips(people: People): Promise<Trips> {
  const manager = people.manager as Actor;
  const serviceIds: Trips['serviceIds'] = {};
  for (const { key, service, tasks } of services) {
    const serviceId = (serviceIds[key] = await addService(manager, service));
    for (const [kind, title, daysBefore] of tasks) await addServiceTask(manager, { serviceId, kind, title, daysBefore });
    await publishService(manager, { serviceId, published: 'yes' });
  }

  const departureIds: Trips['departureIds'] = {};
  const plans = [
    { key: 'soon', service: 'siargao', inDays: 9, seats: 12, guide: 'guide' },
    { key: 'later', service: 'siargao', inDays: 44, seats: 12, guide: 'guide' },
    { key: 'summer', service: 'siargao', inDays: 100, seats: 16, guide: null },
    { key: 'coron', service: 'coron', inDays: 30, seats: 8, guide: 'guide2' },
    { key: 'coron2', service: 'coron', inDays: 75, seats: 8, guide: null },
  ];
  for (const { key, service, inDays, seats, guide } of plans) {
    const departureId = (departureIds[key] = await addDeparture(manager, {
      serviceId: serviceIds[service],
      startsOn: addDays(today(), inDays),
      seats,
    }));
    if (guide) await assignGuide(manager, { departureId, guideId: people[guide]?.accountId });
  }
  return { serviceIds, departureIds };
}
