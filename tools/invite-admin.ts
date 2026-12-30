import { existsSync } from 'node:fs';
import { inviteFirstAdministrator } from '@/modules/identity/system';
import { closeDatabase } from '@/platform/database';

// Makes the first administrator of an empty system and prints the invitation, because nobody can send it yet.
// It takes a name and an email, such as `npm run admin:invite -- "Ada Reyes" ada@islaya.example`.
if (existsSync('.env')) process.loadEnvFile('.env');
const [name = '', email = ''] = process.argv.slice(2);
try {
  console.log(await inviteFirstAdministrator({ name, email }));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
