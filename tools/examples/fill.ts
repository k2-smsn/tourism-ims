import { addBookings } from './bookings';
import { addOrders } from './orders';
import { addPeople } from './people';
import { addTrips } from './trips';

// Everything goes through the modules, so an example can never be in a state that the rules do not allow.
export async function fillWithExamples(password: string): Promise<string[]> {
  const people = await addPeople(password);
  await addOrders(people, await addBookings(people, await addTrips(people)));
  return Object.values(people).map((person) => person.email);
}
