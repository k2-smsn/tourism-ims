import { addDays, today, type Day } from './clock';
import { showMoney, type Centavos } from './money';
import { Refusal } from './refusal';

// Reads values that came from outside. A value that does not fit is refused with a message and never corrected.

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

export function readText(value: unknown, field: string, label: string, longest: number): string {
  if (typeof value !== 'string') throw new Refusal(`Enter the ${label}.`, field);
  const text = value.trim();
  if (text === '') throw new Refusal(`Enter the ${label}.`, field);
  if (text.length > longest) throw new Refusal(`The ${label} can have up to ${longest} characters.`, field);
  if (CONTROL_CHARACTERS.test(text) || !text.isWellFormed()) {
    throw new Refusal(`The ${label} has characters that cannot be used.`, field);
  }
  return text;
}

// Text with several lines. Browsers send a line break as two characters, and one of them is kept.
export function readLines(value: unknown, field: string, label: string, longest: number): string {
  if (typeof value !== 'string') throw new Refusal(`Enter the ${label}.`, field);
  const lines = value.replaceAll('\r\n', '\n').trim();
  if (lines.includes('\n')) {
    readText(lines.replaceAll('\n', ' '), field, label, longest);
    return lines;
  }
  return readText(lines, field, label, longest);
}

// Reads a value that may be left empty. An empty value becomes null.
export function optional<Result>(value: unknown, read: (value: unknown) => Result): Result | null {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '') ? null : read(value);
}

export function readPersonName(value: unknown, field: string, label = 'name'): string {
  const name = readText(value, field, label, 80);
  if (!/^\p{L}[\p{L}\p{M} .'’-]*$/u.test(name)) {
    throw new Refusal(`Use only letters, spaces, hyphens, periods and apostrophes in the ${label}.`, field);
  }
  return name;
}

export function readEmail(value: unknown, field = 'email'): string {
  const email = readText(value, field, 'email address', 150).toLowerCase();
  if (!/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email)) {
    throw new Refusal('Enter a complete email address, such as name@example.com.', field);
  }
  return email;
}

export function readId(value: unknown, what: string): number {
  const id = typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : value;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) throw new Refusal(`Choose ${what}.`);
  return id;
}

export function readChoice<Choice extends string>(
  value: unknown,
  choices: readonly Choice[],
  field: string,
  label: string,
): Choice {
  const choice = choices.find((one) => one === value);
  if (choice === undefined) throw new Refusal(`Choose the ${label} from the list.`, field);
  return choice;
}

export function readPhone(value: unknown, field = 'phone'): string {
  const phone = readText(value, field, 'phone number', 20);
  if (!/^\+?\d[\d ()-]{5,}$/.test(phone)) throw new Refusal('Enter a phone number, such as 0900 000 0000.', field);
  return phone;
}

export function readWhole(value: unknown, field: string, label: string, least: number, most: number): number {
  const number = typeof value === 'string' && /^\d{1,9}$/.test(value.trim()) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < least || number > most) {
    throw new Refusal(`Enter the ${label} as a whole number from ${least} to ${most}.`, field);
  }
  return number;
}

// Reads pesos as they are typed, such as `1500`, `1,500` or `1500.50`.
export function readMoney(value: unknown, field: string, label: string, least: Centavos, most: Centavos): Centavos {
  const text = typeof value === 'string' ? value.trim() : '';
  const amount = /^(\d{1,9}|\d{1,3}(,\d{3}){1,2})(\.\d{1,2})?$/.test(text) ? Math.round(Number(text.replaceAll(',', '')) * 100) : -1;
  if (amount < least || amount > most) {
    throw new Refusal(`Enter the ${label} as an amount from ${showMoney(least)} to ${showMoney(most)}.`, field);
  }
  return amount;
}

export function readDay(value: unknown, field: string, label: string, earliest: Day, latest: Day): Day {
  const day = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  if (!day || Number.isNaN(Date.parse(day)) || addDays(day, 0) !== day) throw new Refusal(`Enter the ${label} as a date.`, field);
  if (day < earliest || day > latest) throw new Refusal(`The ${label} has to be from ${earliest} to ${latest}.`, field);
  return day;
}

// A day on which something new can start: from tomorrow up to two years ahead.
export function readComingDay(value: unknown, field: string, label: string): Day {
  return readDay(value, field, label, addDays(today(), 1), addDays(today(), 730));
}
