import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { addCharge, releaseRefund } from '@/modules/billing';
import { cancelBooking } from '@/modules/bookings';
import { cancelDeparture } from '@/modules/departures';
import { acceptQuotation, askForQuotation, findOwnQuotation, sendQuotation } from '@/modules/quotations';
import * as reports from '@/modules/reports';
import { datesOf, PERIODS, reportMoney, reportTrips } from '@/modules/reports';
import { clock } from '@/platform/clock';
import { attackActions } from '../support/attacks';
import { accountant, addBooking, addTour, addTrip, comingDay, manager, pay, sendPayment } from '../support/shop';
import { addPerson, daysLater, one, rows } from '../support/world';

attackActions(
  'reports',
  reports,
  {
    reportMoney: { run: reportMoney, who: ['manager', 'accounting'], good: () => ({ period: 'this_year' }), changes: [] },
    reportTrips: { run: reportTrips, who: ['manager'], good: () => ({ period: 'this_year' }), changes: [] },
  },
  ['datesOf'],
);

// Runs some work at another moment, written with the time of the office.
async function at<Result>(moment: string, work: () => Promise<Result> | Result): Promise<Result> {
  const before = clock.now;
  clock.now = () => new Date(`${moment}+08:00`);
  try {
    return await work();
  } finally {
    clock.now = before;
  }
}

describe('a period', () => {
  it('is made of whole months at the office', async () => {
    const all = (moment: string) => at(moment, () => PERIODS.map((period) => Object.values(datesOf(period))));
    expect(await all('2027-02-10T09:00:00')).toEqual([
      ['2027-02-01', '2027-02-10'],
      ['2027-01-01', '2027-01-31'],
      ['2026-09-01', '2027-02-10'],
      ['2027-01-01', '2027-02-10'],
      ['2026-01-01', '2026-12-31'],
    ]);
    // One o'clock at night at the office is still the day before in London.
    expect((await all('2028-03-01T01:00:00')).slice(0, 2)).toEqual([['2028-03-01', '2028-03-01'], ['2028-02-01', '2028-02-29']]);
  });
});

describe('the money report', () => {
  it('counts what arrived and what went back, in the month it happened', async () => {
    const planner = await manager();
    const read = () => reportMoney(planner, { period: 'this_year' });
    const before = await read();
    const trip = await addBooking();
    await pay(trip, '6,000');
    await sendPayment(trip, '1,000');
    const cancelled = await addBooking();
    await pay(cancelled, '20,000');
    await cancelBooking(await addPerson('travel_staff'), { bookingId: cancelled.bookingId, by: 'agency', reason: 'Storm' });
    const middle = await read();
    expect(middle.received - before.received).toBe(2_600_000);
    expect(middle.refunded).toBe(before.refunded);
    expect(middle.open).toEqual({ owed: before.open.owed + 1_400_000, late: before.open.late, waiting: before.open.waiting + 100_000, refunding: before.open.refunding + 2_000_000 });

    const { id: refundId } = await one<{ id: string }>(sql`SELECT max(id) AS id FROM refunds`);
    await releaseRefund(await accountant(), { refundId, reference: 'BANK 1' });
    const after = await read();
    expect(after.refunded - before.refunded).toBe(2_000_000);
    expect(after.open.refunding).toBe(before.open.refunding);
    expect(after.months.reduce((sum, month) => sum + month.received, 0)).toBe(after.received);
    expect(after.months.reduce((sum, month) => sum + month.refunded, 0)).toBe(after.refunded);
  });

  it('puts a payment at midnight in the right month', async () => {
    const trip = await addBooking();
    const settle = (moment: string, amount: number) =>
      rows(sql`INSERT INTO payments (invoice_id, amount, source, reference, status, settled_at) VALUES (${trip.invoiceId}, ${amount}, 'test', ${moment}, 'settled', ${moment})`);
    await settle('2020-01-31T23:59:59+08:00', 100);
    await settle('2020-02-01T00:00:00+08:00', 2_000);
    await settle('2020-02-29T23:59:59+08:00', 30_000);
    await settle('2020-03-01T00:00:00+08:00', 400_000);
    const { months, received } = await at('2020-03-15T10:00:00', async () => reportMoney(await manager(), { period: 'last_month' }));
    expect(months).toEqual([{ month: '2020-02', received: 32_000, refunded: 0 }]);
    expect(received).toBe(32_000);
    const year = await at('2021-05-05T10:00:00', async () => reportMoney(await manager(), { period: 'last_year' }));
    expect(year.months).toHaveLength(12);
    expect(year.received).toBe(432_100);
  });

  it('says what is late once its day has passed', async () => {
    const late = async () => (await reportMoney(await manager(), { period: 'this_month' })).open.late;
    const trip = await addBooking();
    // The first payment is due in two days.
    const [now, onTheDay] = [await late(), await daysLater(2, late)];
    expect(onTheDay).toBe(now);
    expect(await daysLater(3, late)).toBeGreaterThanOrEqual(now + 2_000_000);
    expect(trip.invoiceId).toBeGreaterThan(0);
  });
});

describe('the trip report', () => {
  it('counts trips of the period, and cancelled ones apart', async () => {
    const planner = await manager();
    const serviceId = await addTrip();
    const [soon, dropped] = [await addTour({ serviceId, inDays: 20 }), await addTour({ serviceId, inDays: 21 })];
    const first = await addBooking({ departureId: soon });
    await addBooking({ departureId: soon, people: 3 });
    await addBooking({ departureId: dropped });
    await addCharge(await accountant(), { invoiceId: first.invoiceId, kind: 'discount', label: 'Early', amount: '1,000' });
    await cancelDeparture(planner, { departureId: dropped, reason: 'Storm' });
    const find = async () => (await reportTrips(planner, { period: 'half_year' })).services.find((service) => service.serviceId === serviceId);
    expect(await find()).toMatchObject({ trips: 2, people: 5, price: 4_900_000, cancelled: 1 });
    await daysLater(20, async () => expect(await find()).toMatchObject({ seats: 10, seatsTaken: 5 }));
    const { services, total } = await reportTrips(planner, { period: 'half_year' });
    for (const field of ['trips', 'people', 'price', 'cancelled', 'seats', 'seatsTaken'] as const) {
      expect(services.reduce((sum, service) => sum + service[field], 0), field).toBe(total[field]);
    }
    expect(services.map(({ price }) => price)).toEqual(services.map(({ price }) => price).sort((one, other) => other - one));
  });

  it('says how many prices became a trip', async () => {
    const read = async () => (await reportTrips(await manager(), { period: 'this_month' })).quotations;
    const before = await read();
    const customer = await addPerson('customer');
    const wish = { serviceId: await addTrip('on_request'), startsOn: comingDay(40), days: '3', people: '4', wishes: 'Calm' };
    const quotationId = await askForQuotation(customer, wish);
    await askForQuotation(customer, wish);
    await sendQuotation(await addPerson('travel_staff'), { quotationId, amount: '9,000', plan: 'Three days' });
    const validUntil = (await findOwnQuotation(customer, quotationId))?.validUntil?.toISOString();
    await acceptQuotation(customer, { quotationId, validUntil });
    expect(await read()).toEqual({ asked: before.asked + 2, accepted: before.accepted + 1 });
  });
});
