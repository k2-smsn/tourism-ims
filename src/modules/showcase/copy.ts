import { sql } from 'drizzle-orm';
import { publishedServices, type Service } from '@/modules/catalog';
import { departuresOnOffer, type Departure } from '@/modules/departures';
import { readSettings, type Settings } from '@/modules/settings';
import { today } from '@/platform/clock';
import { change, type Change, type Queries } from '@/platform/database';
import { storage } from '@/platform/storage';

// WHAT VISITORS SEE
// Public pages read a saved copy, so they open at once and the database can sleep while nobody works. The copy decides
// nothing. A booking looks at the seats and the price in the database.

const KEY = 'showcase.json';
// Another number makes every older copy useless. It has to change together with the shape of the copy.
const FORMAT = 1;

export type ShownDeparture = Pick<Departure, 'id' | 'startsOn' | 'endsOn' | 'seats' | 'seatsTaken'>;
export type ShownTrip = Pick<
  Service,
  'id' | 'kind' | 'name' | 'place' | 'scene' | 'summary' | 'description' | 'days' | 'price' | 'downPaymentPercent' | 'documents'
> & { departures: ShownDeparture[] };

export interface Showcase {
  trips: ShownTrip[];
  office: Pick<Settings, 'officeAddress' | 'officePhone' | 'officeEmail' | 'officeHours'>;
}

// Every field is named here, so a new column of a table does not become public by itself.
async function collect(from: Queries): Promise<Showcase> {
  const services = await publishedServices(from);
  const departures = Map.groupBy(await departuresOnOffer(from), (departure) => departure.serviceId);
  const { officeAddress, officePhone, officeEmail, officeHours } = await readSettings(from);
  return {
    trips: services.map(({ id, kind, name, place, scene, summary, description, days, price, downPaymentPercent, documents }) => ({
      id, kind, name, place, scene, summary, description, days, price, downPaymentPercent, documents,
      departures: (departures.get(id) ?? []).map(({ id: departureId, startsOn, endsOn, seats, seatsTaken }) => ({
        id: departureId, startsOn, endsOn, seats, seatsTaken,
      })),
    })),
    office: { officeAddress, officePhone, officeEmail, officeHours },
  };
}

async function renew(): Promise<Showcase> {
  return change(async (tx) => {
    // One at a time. The last one to get its turn sees every change that is saved, so an older copy never wins.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('showcase', 0))`);
    const showcase = await collect(tx);
    await storage.save(KEY, new TextEncoder().encode(JSON.stringify({ format: FORMAT, showcase })));
    return showcase;
  });
}

async function savedCopy(): Promise<Showcase | null> {
  const bytes = await storage.load(KEY);
  if (!bytes) return null;
  try {
    const { format, showcase } = JSON.parse(new TextDecoder().decode(bytes)) as { format: number; showcase: Showcase };
    return format === FORMAT ? showcase : null;
  } catch {
    return null;
  }
}

export async function readShowcase(): Promise<Showcase> {
  const { trips, office } = (await savedCopy()) ?? (await renew());
  // A departure that leaves today cannot be booked any more, also when nothing was saved since yesterday.
  const day = today();
  return { trips: trips.map((trip) => ({ ...trip, departures: trip.departures.filter(({ startsOn }) => startsOn > day) })), office };
}

export async function findShownTrip(id: unknown): Promise<ShownTrip | null> {
  return (await readShowcase()).trips.find((trip) => String(trip.id) === id) ?? null;
}

// Makes a new copy and returns the number of trips in it. It repairs a copy that could not be saved after a change.
export async function renewShowcase(): Promise<number> {
  return (await renew()).trips.length;
}

const told = new WeakSet<Change>();

// Something that visitors see is different. The copy is made when it is saved, and once for each change.
export async function onOfferChanged(tx: Change): Promise<void> {
  if (told.has(tx)) return;
  told.add(tx);
  tx.afterSaving(renew);
}
