import { bookForCustomer, bookTrip, findOwnTrip, requestChange } from '@/modules/bookings';
import { findPublishedService } from '@/modules/catalog';
import { addCustomer } from '@/modules/customers';
import { checkProof, proofsOfInvoice, sendProof } from '@/modules/payment-proofs';
import { askForQuotation, sendQuotation } from '@/modules/quotations';
import { addDays, today } from '@/platform/clock';
import type { ExamplePerson, People } from './people';
import type { Trips } from './trips';

// A white picture of one point, because no real receipt or ID may be an example.
export const blankPicture = new Uint8Array(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64'),
);

// The price as a page would show it to somebody who books.
const priceOf = async (serviceId: unknown) => String((await findPublishedService(serviceId))?.price);

export interface Bookings {
  bookingIds: Record<string, number>;
}

export async function addBookings(people: People, { serviceIds, departureIds }: Trips): Promise<Bookings> {
  const { lia, marco, ines, theo, planner, accounting } = people as Record<string, ExamplePerson>;
  if (!lia || !marco || !ines || !theo || !planner || !accounting) throw new Error('An example person is missing.');
  const bookingIds: Bookings['bookingIds'] = {};
  let number = 4100;

  const book = async (key: string, customer: ExamplePerson, service: string, day: { departure?: string; inDays?: number }, people: string, note = '') => {
    const serviceId = serviceIds[service];
    bookingIds[key] = await bookTrip(customer, {
      serviceId,
      price: await priceOf(serviceId),
      departureId: day.departure ? departureIds[day.departure] : '',
      startsOn: day.inDays ? addDays(today(), day.inDays) : '',
      people,
      note,
    });
  };
  const pay = async (key: string, customer: ExamplePerson, amount: string, decision?: 'verified' | 'rejected') => {
    const invoiceId = (await findOwnTrip(customer, bookingIds[key]))?.booking.invoiceId;
    await sendProof(customer, { invoiceId, amount, reference: `BPI ${(number += 7)}`, file: blankPicture });
    if (!decision) return;
    const [proof] = await proofsOfInvoice(customer, invoiceId);
    await checkProof(accounting, { proofId: proof?.id, decision, reason: decision === 'rejected' ? 'The reference is not in the bank list.' : '' });
  };

  await book('lia', lia, 'siargao', { departure: 'soon' }, '2', 'We land at 9 in the morning.');
  await pay('lia', lia, '29,600', 'verified');
  await book('marco', marco, 'siargao', { departure: 'soon' }, '3');
  await pay('marco', marco, '44,400', 'verified');
  await book('ines', ines, 'coron', { departure: 'coron' }, '2', 'One of us does not eat fish.');
  await pay('ines', ines, '17,200', 'verified');
  await requestChange(ines, {
    bookingId: bookingIds.ines, kind: 'move', departureId: departureIds.coron2, startsOn: '', reason: 'My sister can only join in the later week.',
  });
  await book('theo', theo, 'hongkong', { inDays: 52 }, '2');
  await pay('theo', theo, '20,000', 'rejected');
  await pay('theo', theo, '26,400');
  await book('liaLater', lia, 'cordillera', { inDays: 80 }, '4');

  // Somebody without an account, who came to the office.
  const customerId = await addCustomer(planner, {
    name: 'Benito Luna', email: '', phone: '0900 555 0142', address: 'Quezon City', note: 'Prefers a call over an email.',
  });
  bookingIds.benito = await bookForCustomer(planner, {
    customerId, serviceId: serviceIds.siargao, price: await priceOf(serviceIds.siargao), departureId: departureIds.later, startsOn: '', people: '2', note: '',
  });
  // One request still needs a price, and one price waits for an answer.
  const wish = { serviceId: serviceIds.private, startsOn: addDays(today(), 65), days: '5', people: '14' };
  await askForQuotation(marco, { ...wish, wishes: 'A school trip with room for a theatre evening. Two teachers come along.' });
  const quotationId = await askForQuotation(lia, { ...wish, people: '6', wishes: 'My parents turn seventy. Calm water, good food and short walks.' });
  await sendQuotation(planner, {
    quotationId,
    amount: '138,000',
    plan: 'Five days in Dumaguete and Siquijor.\n\nA house by the water with a cook, a van with a driver, and one boat day to Apo Island.\n\nThe last evening is a dinner on the beach for everybody.',
  });
  return { bookingIds };
}
