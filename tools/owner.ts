import type { ClientConfig } from 'pg';
import { databaseSettings } from '@/platform/database-address';
import { environment } from '@/platform/environment';
import { applyChanges, appRole, prepareAppRole } from './postgres';

// WORK THAT ONLY THE OWNER OF THE TABLES MAY DO
// The app signs in with the role of `DATABASE_URL`. These settings reach the same server as the owner, whose name is in
// `DATABASE_OWNER`.

function target(): URL {
  const address = new URL(environment.databaseUrl);
  if (environment.databaseSignIn === 'iam' && decodeURIComponent(address.username) !== appRole) {
    throw new Error(`DATABASE_URL has to use the role ${appRole}, because this is how the app signs in.`);
  }
  return address;
}

export const databaseName = () => decodeURIComponent(target().pathname.slice(1));

// The address that the app uses, with another database behind it.
export function addressFor(name: string): string {
  const address = target();
  address.pathname = `/${name}`;
  return address.href;
}

export function asOwner(name: string): ClientConfig {
  const owner = process.env.DATABASE_OWNER;
  if (!owner) throw new Error('Set DATABASE_OWNER to the role that owns the tables.');
  const address = new URL(addressFor(name));
  address.username = owner;
  return databaseSettings(address.href);
}

// Brings the tables of a database up to date and gives the app its rights. Returns the changes that were missing.
export async function prepareTables(name: string): Promise<string[]> {
  const applied = await applyChanges(asOwner(name));
  await prepareAppRole(asOwner(name), environment.databaseSignIn === 'iam' ? 'iam' : { password: decodeURIComponent(target().password) });
  return applied;
}
