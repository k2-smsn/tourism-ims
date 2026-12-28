import { existsSync } from 'node:fs';
import { databaseSettings } from '@/platform/database-address';
import { environment } from '@/platform/environment';
import { applyChanges, appRole, prepareAppRole, withClient } from './postgres';

// Brings the database of `DATABASE_URL` up to date: makes it when it is missing, applies the changes to its tables, and
// gives the app its rights. It signs in as the owner, whose name is in `DATABASE_OWNER`.
if (existsSync('.env')) process.loadEnvFile('.env');
const owner = process.env.DATABASE_OWNER;
if (!owner) throw new Error('Set DATABASE_OWNER to the role that owns the tables.');
const target = new URL(environment.databaseUrl);
if (environment.databaseSignIn === 'iam' && decodeURIComponent(target.username) !== appRole) {
  throw new Error(`DATABASE_URL has to use the role ${appRole}, because this is how the app signs in.`);
}
const appPassword = decodeURIComponent(target.password);
target.username = owner;
const inside = (name: string) => {
  const address = new URL(target);
  address.pathname = `/${name}`;
  return databaseSettings(address.href);
};
const name = decodeURIComponent(target.pathname.slice(1));

await withClient(inside('postgres'), async (client) => {
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  console.log(rowCount ? `The database ${name} exists.` : `Made the database ${name}.`);
});
for (const change of await applyChanges(inside(name))) console.log(`Applied ${change}`);
await prepareAppRole(inside(name), environment.databaseSignIn === 'iam' ? 'iam' : { password: appPassword });
console.log(`The role ${appRole} has its rights.`);
