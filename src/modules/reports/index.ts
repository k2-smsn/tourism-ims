import { requirePermission, type Actor } from '@/modules/access';
import { moneyBetween, moneyOpen, type OpenMoney } from '@/modules/billing';
import { bookingsMadeBetween } from '@/modules/bookings';
import { servicesByIds } from '@/modules/catalog';
import { departuresBetween } from '@/modules/departures';
import { quotationsAskedBetween } from '@/modules/quotations';
import { addDays, dayOf, today, type Day } from '@/platform/clock';
import { database } from '@/platform/database';
import { readChoice } from '@/platform/input';
import type { Centavos } from '@/platform/money';

// Says how the business did in a period. This module only reads, and each number comes from the module that owns it.

export const PERIODS = ['this_month', 'last_month', 'half_year', 'this_year', 'last_year'] as const;
export type Period = (typeof PERIODS)[number];

export interface Dates {
  from: Day;
  to: Day;
}

const firstOfMonth = (year: number, month: number): Day => new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);

// Every period is made of whole months at the office. One that is not over yet ends today.
export function datesOf(period: Period): Dates {
  const now = today();
  const [year, month] = [Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1];
  const starts: Record<Period, Day> = {
    this_month: firstOfMonth(year, month),
    last_month: firstOfMonth(year, month - 1),
    half_year: firstOfMonth(year, month - 5),
    this_year: firstOfMonth(year, 0),
    last_year: firstOfMonth(year - 1, 0),
  };
  const ends: Partial<Record<Period, Day>> = { last_month: addDays(firstOfMonth(year, month), -1), last_year: addDays(firstOfMonth(year, 0), -1) };
  return { from: starts[period], to: ends[period] ?? now };
}

function monthsIn({ from, to }: Dates): string[] {
  const months: string[] = [];
  const [year, month] = [Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1];
  for (let step = 0; firstOfMonth(year, month + step) <= to; step += 1) months.push(firstOfMonth(year, month + step).slice(0, 7));
  return months;
}

const sum = <Row>(rows: Row[], pick: (row: Row) => number): number => rows.reduce((total, row) => total + pick(row), 0);

// MONEY

export interface MoneyReport extends Dates {
  months: { month: string; received: Centavos; refunded: Centavos }[];
  received: Centavos;
  refunded: Centavos;
  // How it stands at this moment, whatever the period is.
  open: OpenMoney;
}

export async function reportMoney(actor: Actor, input: { period: unknown }): Promise<MoneyReport> {
  requirePermission(actor, 'reports.money');
  const dates = datesOf(readChoice(input.period, PERIODS, 'period', 'period'));
  const { payments, refunds } = await moneyBetween(database(), dates.from, dates.to);
  const inMonth = (rows: { amount: Centavos; at: Date }[], month: string) =>
    sum(rows.filter(({ at }) => dayOf(at).startsWith(month)), (row) => row.amount);
  const months = monthsIn(dates).map((month) => ({ month, received: inMonth(payments, month), refunded: inMonth(refunds, month) }));
  return {
    ...dates,
    months,
    received: sum(payments, (row) => row.amount),
    refunded: sum(refunds, (row) => row.amount),
    open: await moneyOpen(database()),
  };
}

// TRIPS

export interface ServiceReport {
  serviceId: number;
  name: string;
  // What was booked in the period, without what was cancelled since.
  trips: number;
  people: number;
  price: Centavos;
  cancelled: number;
  // Seats of the departures that leave in the period. Both are zero for a service without fixed days.
  seats: number;
  seatsTaken: number;
}

export interface TripReport extends Dates {
  services: ServiceReport[];
  total: Omit<ServiceReport, 'serviceId' | 'name'>;
  quotations: { asked: number; accepted: number };
}

export async function reportTrips(actor: Actor, input: { period: unknown }): Promise<TripReport> {
  requirePermission(actor, 'reports.trips');
  const { from, to } = datesOf(readChoice(input.period, PERIODS, 'period', 'period'));
  const booked = await bookingsMadeBetween(database(), from, to);
  const leaving = await departuresBetween(database(), from, to);
  const known = await servicesByIds(database(), [...new Set([...booked, ...leaving].map((row) => row.serviceId))]);
  const services = [...known.values()].map(({ id, name }): ServiceReport => {
    const own = booked.filter((booking) => booking.serviceId === id);
    const kept = own.filter((booking) => booking.status !== 'cancelled');
    const departures = leaving.filter((departure) => departure.serviceId === id);
    return {
      serviceId: id,
      name,
      trips: kept.length,
      people: sum(kept, (booking) => booking.people),
      price: sum(kept, (booking) => booking.balance.total),
      cancelled: own.length - kept.length,
      seats: sum(departures, (departure) => departure.seats),
      seatsTaken: sum(departures, (departure) => departure.seatsTaken),
    };
  });
  services.sort((one, other) => other.price - one.price || one.name.localeCompare(other.name));
  const all = (field: 'trips' | 'people' | 'price' | 'cancelled' | 'seats' | 'seatsTaken') => sum(services, (service) => service[field]);
  return {
    from,
    to,
    services,
    total: { trips: all('trips'), people: all('people'), price: all('price'), cancelled: all('cancelled'), seats: all('seats'), seatsTaken: all('seatsTaken') },
    quotations: await quotationsAskedBetween(database(), from, to),
  };
}
