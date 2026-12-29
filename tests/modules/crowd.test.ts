import { expect, it } from 'vitest';
import { bookTrip } from '@/modules/bookings';
import { addTour, addTrip, shownPrice } from '../support/shop';
import { addPerson } from '../support/world';

// A change that needs a second connection waits for ever when the others hold all of them and do the same.
it('many people book the same departure at the same moment, and everybody gets an answer', async () => {
  const serviceId = await addTrip('scheduled');
  const price = await shownPrice(serviceId);
  const departureId = await addTour({ serviceId, seats: 12 });
  const people = await Promise.all(Array.from({ length: 15 }, () => addPerson('customer')));
  const bookings = await Promise.allSettled(people.map((person) => bookTrip(person, { serviceId, price, departureId, startsOn: '', people: '1', note: '' })));
  expect(bookings.filter(({ status }) => status === 'fulfilled')).toHaveLength(12);
  const refusals = bookings.flatMap((one) => (one.status === 'rejected' ? [String(one.reason.message)] : []));
  expect(refusals).toEqual(Array.from({ length: 3 }, () => 'This departure is full.'));
}, 20_000);
