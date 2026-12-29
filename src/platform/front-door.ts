import { timingSafeEqual } from 'node:crypto';
import { environment } from './environment';
import { readSecretOnce } from './secrets';

// WHO MAY KNOCK
// On AWS the app has a public address of its own next to the one of the website. CloudFront sends a secret with every
// request, and a request without it is refused. Otherwise anybody could make up the address of the visitor, which the
// limit on wrong passwords depends on.

export const SECRET_HEADER = 'x-front-door';

export async function cameThroughFrontDoor(shown: string | null): Promise<boolean> {
  const name = environment.frontDoorSecretName;
  if (!name) return true;
  // Nobody is let in while the secret cannot be read.
  const [expected, given] = [Buffer.from(await readSecretOnce(name)), Buffer.from(shown ?? '')];
  return expected.length === given.length && timingSafeEqual(expected, given);
}
