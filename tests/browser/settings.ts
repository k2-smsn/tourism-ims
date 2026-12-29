import { resolve } from 'node:path';
import { addressOf } from '../../tools/postgres';

export const sitePort = 3100;
export const postgresPort = 54332;
export const site = `http://localhost:${sitePort}`;

// A second copy of the app, whose database falls asleep when a test asks for it.
export const sleepySite = 'http://localhost:3101';
// The packed app, whose database can fall asleep as well.
export const packedSite = 'http://localhost:3102';
export const sleeperPort = 54333;
export const sleeperControl = 'http://localhost:54334';
export const WAKE_TAKES = 6_000;
// Its files are its own, because other tests remove the saved copy of the public pages, and making a new one wakes the database.
export const sleepyFiles = resolve('.local/browser-files-sleepy');

export const environment = {
  DATABASE_URL: addressOf(postgresPort, 'browser'),
  SITE_URL: site,
  MAIL_FOLDER: resolve('.local/browser-mail'),
  FILE_FOLDER: resolve('.local/browser-files'),
  VISITOR_ADDRESS_HEADER: 'x-forwarded-for',
  SEAL_SECRET: 'a-seal-for-tests',
};

export const PASSWORD = 'Harbour2026';
