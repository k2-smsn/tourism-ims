import { addAppointments } from './appointments';
import { addBookings } from './bookings';
import { addOrders } from './orders';
import { addPeople } from './people';
import { addTravelers } from './travelers';
import { addTrips } from './trips';

// Everything goes through the modules, so an example can never be in a state that the rules do not allow.
export async function fillWithExamples(password: string): Promise<string[]> {
  const people = await addPeople(password);
  const bookings = await addBookings(people, await addTrips(people));
  await addOrders(people, bookings);
  await addTravelers(people, bookings);
  await addAppointments(people);
  return Object.values(people).map((person) => person.email);
}
