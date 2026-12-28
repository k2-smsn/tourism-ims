import { timingSafeEqual } from 'node:crypto';
import { environment } from './environment';

// WHO MAY KNOCK
// On AWS the app has a public address of its own next to the one of the website. CloudFront sends a secret with every
// request, and a request without it is refused. Otherwise anybody could make up the address of the visitor, which the
// limit on wrong passwords depends on.

export const SECRET_HEADER = 'x-front-door';

let secret: Promise<string> | undefined;

async function readSecret(name: string): Promise<string> {
  const { SSMClient, GetParameterCommand } = await import('@aws-sdk/client-ssm');
  const { Parameter } = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  if (!Parameter?.Value) throw new Error(`The secret ${name} is empty.`);
  return Parameter.Value;
}

export async function cameThroughFrontDoor(shown: string | null): Promise<boolean> {
  const name = environment.frontDoorSecretName;
  if (!name) return true;
  // Read once. After a failure the next request tries again, and nobody is let in until it works.
  secret ??= readSecret(name).catch((error) => {
    secret = undefined;
    throw error;
  });
  const [expected, given] = [Buffer.from(await secret), Buffer.from(shown ?? '')];
  return expected.length === given.length && timingSafeEqual(expected, given);
}
