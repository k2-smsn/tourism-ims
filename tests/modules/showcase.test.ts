import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookTrip, cancelBooking } from '@/modules/bookings';
import { editService, publishService } from '@/modules/catalog';
import { addDeparture, assignGuide, cancelDeparture, changeSeats, openDeparture } from '@/modules/departures';
import { changeSetting } from '@/modules/settings';
import * as showcaseModule from '@/modules/showcase';
import { findShownTrip, readShowcase } from '@/modules/showcase';
import { renewShowcase } from '@/modules/showcase/system';
import { closeDatabase } from '@/platform/database';
import { storage } from '@/platform/storage';
import { WRONG_VALUES } from '../support/attacks';
import { addTour, addTrip, comingDay, manager, serviceDetails, shownPrice } from '../support/shop';
import { addPerson, daysLater, outcomeOf, refusalOf } from '../support/world';

const place = () => join(process.env.FILE_FOLDER ?? '', 'showcase.json');
const priceOf = async (id: number) => (await findShownTrip(String(id)))?.price;

afterEach(() => vi.restoreAllMocks());

it('offers these functions and no other', () => {
  expect(Object.keys(showcaseModule).sort()).toEqual(['findShownTrip', 'onOfferChanged', 'readShowcase']);
});

describe('the copy', () => {
  it('holds what visitors may see and nothing more', async () => {
    const serviceId = await addTrip('scheduled');
    await addTour({ serviceId, guide: await addPerson('tour_guide') });
    const { trips, office } = await readShowcase();
    const trip = trips.find(({ id }) => id === serviceId);
    expect(Object.keys(trip ?? {}).sort()).toEqual([
      'days', 'departures', 'description', 'documents', 'downPaymentPercent', 'id', 'kind', 'name', 'place', 'price', 'scene', 'summary',
    ]);
    expect(Object.keys(trip?.departures[0] ?? {}).sort()).toEqual(['endsOn', 'id', 'seats', 'seatsTaken', 'startsOn']);
    expect(Object.keys(office).sort()).toEqual(['officeAddress', 'officeEmail', 'officeHours', 'officePhone']);
    expect(await readFile(place(), 'utf8')).not.toMatch(/Bank|guide|cancelReason/i);
  });

  it('is new after every step that changes the offer', async () => {
    const boss = await manager();
    const [staff, customer, administrator] = [await addPerson('travel_staff'), await addPerson('customer'), await addPerson('administrator')];
    const serviceId = await addTrip('scheduled');
    const shown = () => findShownTrip(String(serviceId));
    const departureId = await addTour({ serviceId, seats: 10 });
    expect((await shown())?.departures.map(({ id }) => id)).toEqual([departureId]);
    const details = { ...serviceDetails('scheduled'), name: `Showcase ${serviceId}` };
    let bookingId = 0;
    const steps: [string, () => Promise<unknown>][] = [
      ['edit', () => editService(boss, { ...details, price: '12,345', serviceId })],
      ['hide', () => publishService(boss, { serviceId, published: 'no' })],
      ['publish', () => publishService(boss, { serviceId, published: 'yes' })],
      ['another departure', () => addDeparture(boss, { serviceId, startsOn: comingDay(90), seats: '5' })],
      ['seats', () => changeSeats(boss, { departureId, seats: '9' })],
      ['close', () => openDeparture(boss, { departureId, open: 'no' })],
      ['open', () => openDeparture(boss, { departureId, open: 'yes' })],
      ['book', async () => (bookingId = await bookTrip(customer, { serviceId, price: await shownPrice(serviceId), departureId, startsOn: '', people: '2', note: '' }))],
      ['cancel the booking', () => cancelBooking(staff, { bookingId, by: 'customer', reason: 'Plans' })],
      ['cancel the departure', () => cancelDeparture(boss, { departureId, reason: 'Storm' })],
      ['contact', () => changeSetting(administrator, { key: 'officePhone', value: '0900 123 4567' })],
    ];
    for (const [name, step] of steps) {
      const before = JSON.stringify(await readShowcase());
      await step();
      const after = JSON.stringify(await readShowcase());
      expect(after, name).not.toBe(before);
      await renewShowcase();
      expect(JSON.stringify(await readShowcase()), name).toBe(after);
    }
    expect((await readShowcase()).office.officePhone).toBe('0900 123 4567');
  });

  it('opens without a database', async () => {
    const serviceId = await addTrip('any_date');
    const address = process.env.DATABASE_URL;
    await closeDatabase();
    process.env.DATABASE_URL = 'postgres://nobody@localhost:1/nothing';
    try {
      expect(await priceOf(serviceId)).toBeGreaterThan(0);
      expect((await readShowcase()).trips.length).toBeGreaterThan(0);
    } finally {
      await closeDatabase();
      process.env.DATABASE_URL = address;
    }
  });

  it('drops a departure on the day it leaves, without any change', async () => {
    const serviceId = await addTrip('scheduled');
    await addTour({ serviceId, inDays: 40 });
    const shown = async () => (await findShownTrip(String(serviceId)))?.departures.length;
    expect(await daysLater(39, shown)).toBe(1);
    expect(await daysLater(40, shown)).toBe(0);
  });

  it('is made again when it is missing, broken or of an older shape', async () => {
    const serviceId = await addTrip('any_date');
    await storage.remove('showcase.json');
    expect(await priceOf(serviceId)).toBeGreaterThan(0);
    for (const broken of ['', '{"format":1,"show', 'null', '{"format":0,"showcase":{"trips":[]}}']) {
      await writeFile(place(), broken);
      expect(await priceOf(serviceId), broken).toBeGreaterThan(0);
      expect(JSON.parse(await readFile(place(), 'utf8')).format).toBe(1);
    }
  });

  it('is never replaced by an older one', async () => {
    const serviceId = await addTrip('any_date');
    const save = storage.save;
    // The first copy is made before the price changes, and is slow to save.
    let started: () => void = () => undefined;
    const reading = new Promise<void>((done) => (started = done));
    vi.spyOn(storage, 'save').mockImplementationOnce(async (key, bytes) => {
      started();
      await new Promise((done) => setTimeout(done, 200));
      await save(key, bytes);
    });
    const slow = renewShowcase();
    await reading;
    await editService(await manager(), { ...serviceDetails('any_date'), name: `Slow ${serviceId}`, price: '777', serviceId });
    await slow;
    expect(await priceOf(serviceId)).toBe(77_700);
  });

  it('that cannot be saved does not stop the change, and the next run repairs it', async () => {
    const serviceId = await addTrip('any_date');
    const old = await priceOf(serviceId);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(storage, 'save').mockRejectedValueOnce(new Error('No space.'));
    await editService(await manager(), { ...serviceDetails('any_date'), name: `Late ${serviceId}`, price: '888', serviceId });
    expect(logged).toHaveBeenCalledOnce();
    expect(await priceOf(serviceId)).toBe(old);
    expect(await renewShowcase()).toBeGreaterThan(0);
    expect(await priceOf(serviceId)).toBe(88_800);
  });

  it('is made once for a change, and not at all for a refused or an unrelated one', async () => {
    const boss = await manager();
    const serviceId = await addTrip('scheduled');
    const departureId = await addTour({ serviceId, seats: 3 });
    const customer = await addPerson('customer');
    const price = await shownPrice(serviceId);
    const saved = vi.spyOn(storage, 'save');
    await refusalOf(() => bookTrip(customer, { serviceId, price, departureId, startsOn: '', people: '4', note: '' }));
    await assignGuide(boss, { departureId, guideId: (await addPerson('tour_guide')).accountId });
    expect(saved).not.toHaveBeenCalled();
    await bookTrip(customer, { serviceId, price, departureId, startsOn: '', people: '1', note: '' });
    expect(saved).toHaveBeenCalledTimes(1);
    // A cancelled departure also cancels its bookings and releases their seats.
    await cancelDeparture(boss, { departureId, reason: 'Storm' });
    expect(saved).toHaveBeenCalledTimes(2);
  });

  it('changes no table', async () => {
    expect((await outcomeOf(renewShowcase)).changed).toEqual([]);
  });
});

it('a trip is found by its number only', async () => {
  const serviceId = await addTrip('any_date');
  for (const wrong of [...WRONG_VALUES, ` ${serviceId}`, `${serviceId}.0`, `0${serviceId}`, serviceId]) expect(await findShownTrip(wrong)).toBeNull();
  expect((await findShownTrip(String(serviceId)))?.id).toBe(serviceId);
});
