import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fillWithExamples } from './examples/fill';
import { closeDatabase } from '@/platform/database';

// Fills an empty system with made-up people and trips. It refuses a system that already has accounts.
if (existsSync('.env')) process.loadEnvFile('.env');
const password = process.env.EXAMPLE_PASSWORD ?? `Trip${randomBytes(6).toString('hex')}1`;
try {
  const emails = await fillWithExamples(password);
  console.log(`Everybody signs in with the password ${password}\n\n${emails.join('\n')}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
