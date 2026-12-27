import { existsSync } from 'node:fs';
import { runJobs } from '@/jobs';
import { closeDatabase } from '@/platform/database';

// Runs everything that belongs to the clock once, such as reminders and unpaid bookings.
if (existsSync('.env')) process.loadEnvFile('.env');
const report = await runJobs();
await closeDatabase();
console.log(report);
if (Object.values(report).includes('failed')) process.exitCode = 1;
