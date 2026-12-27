import { addTraveler, checkDocument, listTravelers, sendDocument } from '@/modules/travelers';
import { blankPicture, type Bookings } from './bookings';
import type { ExamplePerson, People } from './people';

type Person = [name: string, birthdate: string, contact: string, needs?: string];

export async function addTravelers(people: People, { bookingIds }: Bookings): Promise<void> {
  const { lia, marco, planner } = people as Record<string, ExamplePerson>;
  if (!lia || !marco || !planner) throw new Error('An example person is missing.');

  const list = async (customer: ExamplePerson, bookingId: number | undefined, group: Person[]) => {
    for (const [name, birthdate, emergencyContact, needs = ''] of group) {
      await addTraveler(customer, { bookingId, name, birthdate, passportNumber: '', passportExpiresOn: '', needs, emergencyContact });
    }
    for (const { id } of await listTravelers(customer, bookingId)) await sendDocument(customer, { travelerId: id, kind: 'id', file: blankPicture });
    return (await listTravelers(planner, bookingId)).flatMap((traveler) => traveler.documents);
  };
  const documents = await list(lia, bookingIds.lia, [
    ['Lia Santos', '1991-05-20', 'Ana Santos, 0900 555 0151'],
    ['Rafael Santos', '1989-11-02', 'Ana Santos, 0900 555 0151', 'Allergic to shrimp'],
  ]);
  for (const { id } of documents) await checkDocument(planner, { documentId: id, decision: 'verified', reason: '' });

  // One person is still missing here, and one document has to be sent again.
  const [first] = await list(marco, bookingIds.marco, [
    ['Marco Reyes', '1984-02-14', 'Delia Reyes, 0900 555 0152'],
    ['Delia Reyes', '1986-08-30', 'Marco Reyes, 0900 555 0153', 'Vegetarian'],
  ]);
  await checkDocument(planner, { documentId: first?.id, decision: 'rejected', reason: 'The lower half of the ID is cut off.' });
}
