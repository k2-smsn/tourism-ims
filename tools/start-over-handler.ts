import { readSecret } from '@/platform/secrets';
import { startOverIfUsed } from './start-over';

// The entry for the timer in the cloud. The passwords are read only when they are needed.
export async function handler(): Promise<string> {
  const said = await startOverIfUsed(async () => ({
    testers: await readSecret(process.env.TESTERS_PASSWORD_NAME ?? ''),
    administrator: await readSecret(process.env.ADMINISTRATOR_PASSWORD_NAME ?? ''),
  }));
  console.log(said);
  return said;
}
