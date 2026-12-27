// Days are written as `2026-12-05` and always mean a day at the office, wherever the server is.
export type Day = string;

const ZONE = 'Asia/Manila';
const dayAt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const ONE_DAY = 24 * 60 * 60 * 1000;

// The time of every rule. The tests move it.
export const clock = { now: () => new Date() };

export const dayOf = (moment: Date): Day => dayAt.format(moment);
export const today = (): Day => dayOf(clock.now());

export function addDays(day: Day, count: number): Day {
  return new Date(Date.parse(day) + count * ONE_DAY).toISOString().slice(0, 10);
}

// The number of days from the first day to the second. It is negative when the second one is earlier.
export function daysBetween(from: Day, to: Day): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / ONE_DAY);
}

export function hoursFromNow(hours: number): Date {
  return new Date(clock.now().getTime() + hours * 60 * 60 * 1000);
}

// The first moment of a day at the office, and the first moment after the last day.
export const startOf = (day: Day): Date => momentAt(day, '00:00');
export const endOf = (day: Day): Date => startOf(addDays(day, 1));

// The moment of a time at the office, such as `09:00`. The Philippines has no summer time.
export function momentAt(day: Day, time: string): Date {
  return new Date(`${day}T${time}:00+08:00`);
}
