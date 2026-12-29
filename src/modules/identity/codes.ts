import { createHash, randomBytes } from 'node:crypto';
import { withSeal } from '@/platform/seal';

// The code of a session or a link. Its seal tells it from one that somebody made up.
export async function newCode(): Promise<string> {
  return withSeal(randomBytes(32).toString('base64url'));
}

export function hashOf(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
