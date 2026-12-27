// Dates are shown in the time of the office, wherever the server or the reader is.
const zone = 'Asia/Manila';
const day = new Intl.DateTimeFormat('en-PH', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' });
const moment = new Intl.DateTimeFormat('en-PH', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export const showDay = (date: Date) => day.format(date);
export const showMoment = (date: Date) => moment.format(date);

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// Days are stored without a time, so they are read in the zone that keeps the date.
const calendarDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const showDate = (date: string) => calendarDay.format(new Date(date));
export const showDates = (from: string, to: string) => (from === to ? showDate(from) : `${showDate(from)} to ${showDate(to)}`);
