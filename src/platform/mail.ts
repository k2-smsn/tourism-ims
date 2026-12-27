import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { environment } from './environment';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

// Writes the email to a folder, where a developer or a test can open it.
export async function sendMail(mail: Mail): Promise<void> {
  await mkdir(environment.mailFolder, { recursive: true });
  const name = `${Date.now()}-${randomUUID()}.json`;
  await writeFile(join(environment.mailFolder, name), JSON.stringify(mail, null, 2));
}
