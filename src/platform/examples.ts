import { environment } from './environment';
import { storage } from './storage';

// EXAMPLE DATA THAT STARTS OVER
// A website for testers goes back to its beginning every hour. Looking into the database would wake it, so a file says
// whether there is anything to undo. A visitor who never signs in leaves nothing but a request for a link.

const SIGNED_IN = 'examples-signed-in';
const STARTED = 'examples-started';

export async function noteSignIn(): Promise<void> {
  if (!environment.examplesStartOver) return;
  try {
    await storage.save(SIGNED_IN, new Uint8Array());
  } catch (error) {
    // The data then starts over with the next sign-in, or after a day. This person is not held up.
    console.error('The sign-in was not noted for the example data.', error);
  }
}

export const somebodySignedIn = async () => (await storage.load(SIGNED_IN)) !== null;

// Without both notes the data counts as endlessly old. So a run that is cut off after this is repeated an hour later.
export async function forgetNotes(): Promise<void> {
  await storage.remove(STARTED);
  await storage.remove(SIGNED_IN);
}

export const noteStart = (at: Date) => storage.save(STARTED, new TextEncoder().encode(at.toISOString()));

// The time in milliseconds since the data last started over. It is endless when that never happened.
export async function ageOfExamples(now: Date): Promise<number> {
  const bytes = await storage.load(STARTED);
  const started = bytes ? Date.parse(new TextDecoder().decode(bytes)) : NaN;
  return Number.isNaN(started) ? Infinity : now.getTime() - started;
}
