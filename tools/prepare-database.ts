import { existsSync } from 'node:fs';
import { asOwner, databaseName, prepareTables } from './owner';
import { appRole, withClient } from './postgres';

// Brings the database of `DATABASE_URL` up to date: makes it when it is missing, applies the changes to its tables, and
// gives the app its rights.
if (existsSync('.env')) process.loadEnvFile('.env');
const name = databaseName();
await withClient(asOwner('postgres'), async (client) => {
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!rowCount) await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  console.log(rowCount ? `The database ${name} exists.` : `Made the database ${name}.`);
});
for (const change of await prepareTables(name)) console.log(`Applied ${change}`);
console.log(`The role ${appRole} has its rights.`);
