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
export const showDates = (from: string, to: string) => (from === to ? showDate(from) : calendarDay.formatRange(new Date(from), new Date(to)));

// Without the weekday and the year, for lists where the day is one detail of many.
const shortDay = new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', day: 'numeric', month: 'short' });
export const showShortDate = (date: string) => shortDay.format(new Date(date));

// An hour of the day, such as 9:00 AM.
export const showHour = (hour: number) => `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`;

const monthNames = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const showMonth = (month: string) => monthNames.format(new Date(`${month}-01`));
