import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Refusal } from '@/platform/refusal';

const derive = promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(scrypt);
const cost = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY_LENGTH, cost);
  return `${salt.toString('base64url')}.${key.toString('base64url')}`;
}

// Compared when there is no account, so the answer takes the same time and does not tell that the email is unknown.
const nobody = `${Buffer.alloc(16).toString('base64url')}.${Buffer.alloc(KEY_LENGTH).toString('base64url')}`;

export async function passwordFits(password: string, hash: string | null | undefined): Promise<boolean> {
  const [salt = '', key = ''] = (hash ?? nobody).split('.');
  const expected = Buffer.from(key, 'base64url');
  const given = await derive(password, Buffer.from(salt, 'base64url'), KEY_LENGTH, cost);
  return timingSafeEqual(given, expected) && hash != null;
}

// An existing password is only compared, so it has no rules besides its length.
export function readPassword(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') throw new Refusal('Enter your password.', field);
  if (value.length > 128) throw new Refusal('The email or password is incorrect.', field);
  return value;
}

export function readNewPassword(value: unknown, field = 'password'): string {
  if (typeof value !== 'string' || value === '') throw new Refusal('Choose a password.', field);
  if (value.length < 8 || value.length > 128) throw new Refusal('Use 8 to 128 characters for the password.', field);
  if (!/\p{L}/u.test(value) || !/\d/.test(value)) {
    throw new Refusal('Use at least one letter and one number in the password.', field);
  }
  return value;
}
