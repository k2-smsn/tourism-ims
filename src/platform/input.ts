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
