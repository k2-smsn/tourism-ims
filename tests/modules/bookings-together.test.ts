import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { addCharge, balanceOf } from '@/modules/billing';
import { bookTrip, cancelBooking, listOwnTrips, moveBooking } from '@/modules/bookings';
import { cancelDeparture } from '@/modules/departures';
import { checkProof } from '@/modules/payment-proofs';
import { database } from '@/platform/database';
import { addTour, addTrip, manager, sendPayment, shownPrice } from '../support/shop';
import { addPerson, rows } from '../support/world';

describe('many steps at the same moment', () => {
  it('never break the seats or the money, in any order', async () => {
    const [desk, planner, accounting] = [await addPerson('travel_staff'), await manager(), await addPerson('accounting')];
    const serviceId = await addTrip();
    const price = await shownPrice(serviceId);
    const tours = [await addTour({ serviceId, inDays: 40 }), await addTour({ serviceId, inDays: 50 }), await addTour({ serviceId, inDays: 20 })];
    const people = await Promise.all(Array.from({ length: 6 }, () => addPerson('customer')));
    // The same seed gives the same steps, so a failure can be repeated.
    let seed = 20_270;
    const pick = <Item>(items: readonly Item[]): Item => {
      seed = (seed * 48_271) % 2_147_483_647;
      return items[seed % items.length] as Item;
    };
    const anyId = async (table: string) => {
      const found = await rows<{ id: string }>(sql`SELECT id FROM ${sql.identifier(table)} ORDER BY id`);
      return found.length > 0 ? pick(found).id : '1';
    };
    const steps = [
      () => bookTrip(pick(people), { serviceId, price, departureId: pick(tours), startsOn: '', people: pick(['1', '2', '3']), note: '' }),
      async () => cancelBooking(desk, { bookingId: await anyId('bookings'), by: pick(['customer', 'agency']), reason: 'Plans' }),
      async () => moveBooking(desk, { bookingId: await anyId('bookings'), departureId: pick(tours), startsOn: '', fee: pick(['', 'yes']) }),
      async () => {
        const customer = pick(people);
        const [trip] = await listOwnTrips(customer);
        if (trip) await sendPayment({ customer, invoiceId: trip.invoiceId }, pick(['6,000', '3,000', '100']));
      },
      async () => checkProof(accounting, { proofId: await anyId('payment_proofs'), decision: pick(['verified', 'verified', 'rejected']), reason: 'No' }),
      async () => addCharge(accounting, { invoiceId: await anyId('invoices'), kind: pick(['charge', 'discount']), label: 'Change', amount: pick(['500', '4,000']) }),
    ];
    const faults: unknown[] = [];
    let done = 0;
    // How many steps are refused depends on the speed of the computer, so a slow one gets more rounds.
    const enough = 80;
    for (let round = 0; round < 40 || (done <= enough && round < 80); round += 1) {
      const answers = await Promise.allSettled(Array.from({ length: 5 }, () => pick(steps)()));
      done += answers.filter(({ status }) => status === 'fulfilled').length;
      for (const answer of answers) if (answer.status === 'rejected' && answer.reason?.name !== 'Refusal') faults.push(answer.reason);
      if (round === 35) await cancelDeparture(planner, { departureId: tours[2], reason: 'Storm' }).catch(() => {});
    }
    expect(faults).toEqual([]);
    expect(done, 'steps that were not refused').toBeGreaterThan(enough);

    const wrongSeats = await rows(sql`
      SELECT d.id FROM departures d LEFT JOIN bookings b ON b.departure_id = d.id AND b.status <> 'cancelled'
      GROUP BY d.id HAVING d.seats_taken <> coalesce(sum(b.people), 0)`);
    expect(wrongSeats).toEqual([]);
    // Whatever was paid is kept up to the price, sent back, or waiting to be sent back.
    for (const { id } of await rows<{ id: string }>(sql`SELECT id FROM invoices`)) {
      const { total, paid, refunded, refunding, owed } = await balanceOf(database(), Number(id));
      expect(total).toBeGreaterThanOrEqual(0);
      expect(paid - refunded - refunding).toBe(total - owed);
    }
    const unconfirmed = (await Promise.all(people.map((person) => listOwnTrips(person)))).flat().filter(({ status, balance }) => status === 'pending' && balance.covered && balance.total > 0);
    expect(unconfirmed).toEqual([]);
  });
});
