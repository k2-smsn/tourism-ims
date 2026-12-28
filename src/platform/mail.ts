import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { environment } from './environment';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export async function sendMail(mail: Mail): Promise<void> {
  const from = environment.mailFrom;
  await (from ? sendWithSes(from, mail) : writeToFolder(mail));
}

// Writes the email to a folder, where a developer or a test can open it.
async function writeToFolder(mail: Mail): Promise<void> {
  await mkdir(environment.mailFolder, { recursive: true });
  const name = `${Date.now()}-${randomUUID()}.json`;
  await writeFile(join(/* turbopackIgnore: true */ environment.mailFolder, name), JSON.stringify(mail, null, 2));
}

let client: import('@aws-sdk/client-sesv2').SESv2Client | undefined;

async function sendWithSes(from: string, { to, subject, text }: Mail): Promise<void> {
  const { SESv2Client, SendEmailCommand } = await import('@aws-sdk/client-sesv2');
  client ??= new SESv2Client({});
  const content = (Data: string) => ({ Data, Charset: 'UTF-8' });
  try {
    await client.send(
      new SendEmailCommand({
        FromEmailAddress: from,
        Destination: { ToAddresses: [to] },
        Content: { Simple: { Subject: content(subject), Body: { Text: content(text) } } },
      }),
    );
  } catch (error) {
    // The message of the service repeats the address of the person, which does not belong in a log.
    throw new Error(`The mail service did not take the email. Its reason was ${error instanceof Error ? error.name : 'unknown'}.`);
  }
}
