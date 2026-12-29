import { createHmac, timingSafeEqual } from 'node:crypto';
import { environment } from './environment';
import { readSecretOnce } from './secrets';

// WHAT THIS APP GAVE OUT ITSELF
// A seal proves that a text comes from this app. So a session or a link that somebody made up is turned away without a
// question to the database, which would wake it. A seal opens nothing by itself.

const key = async () => (environment.sealSecretName ? readSecretOnce(environment.sealSecretName) : environment.sealSecret);

export async function sealOf(...parts: string[]): Promise<string> {
  return createHmac('sha256', await key()).update(JSON.stringify(parts)).digest('base64url');
}

export async function withSeal(text: string): Promise<string> {
  return `${text}.${await sealOf('text', text)}`;
}

export async function hasSeal(value: unknown): Promise<boolean> {
  if (typeof value !== 'string') return false;
  const end = value.lastIndexOf('.');
  if (end < 1) return false;
  const [expected, given] = [Buffer.from(await sealOf('text', value.slice(0, end))), Buffer.from(value.slice(end + 1))];
  return expected.length === given.length && timingSafeEqual(expected, given);
}
