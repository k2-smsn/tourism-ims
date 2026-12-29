import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { afterAll, inject } from 'vitest';
import { answer } from '@/modules/identity/links';
import { cost } from '@/modules/identity/passwords';
import { closeDatabase } from '@/platform/database';
import { addressOf, appRole, withClient } from '../../tools/postgres';
import { closeOwner } from './owner';

// Every test file works in its own copy of the empty database, so files can run at the same time.
const port = inject('postgresPort');
const name = `test_${randomUUID().replaceAll('-', '')}`;
await withClient(addressOf(port, 'postgres'), (client) =>
  client.query(`CREATE DATABASE "${name}" TEMPLATE "${inject('template')}"`),
);

cost.N = 2 ** 10;
answer.milliseconds = 20;

// The app has the same limited rights as in production, and the test itself looks at everything.
process.env.DATABASE_URL = addressOf(port, name, appRole);
process.env.OWNER_DATABASE_URL = addressOf(port, name);
process.env.SITE_URL = 'https://islaya.example';
process.env.MAIL_FOLDER = `.local/test-mail/${name}`;
process.env.FILE_FOLDER = `.local/test-files/${name}`;
process.env.VISITOR_ADDRESS_HEADER = 'x-forwarded-for';
process.env.SEAL_SECRET = 'a-seal-for-tests';

afterAll(async () => {
  await closeDatabase();
  await closeOwner();
  await withClient(addressOf(port, 'postgres'), (client) => client.query(`DROP DATABASE "${name}" WITH (FORCE)`));
  await rm(`.local/test-mail/${name}`, { recursive: true, force: true });
  await rm(`.local/test-files/${name}`, { recursive: true, force: true });
});
