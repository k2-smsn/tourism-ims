import { resolve } from 'node:path';
import { addressOf } from '../../tools/postgres';

export const sitePort = 3100;
export const postgresPort = 54332;
export const site = `http://localhost:${sitePort}`;

export const environment = {
  DATABASE_URL: addressOf(postgresPort, 'browser'),
  SITE_URL: site,
  MAIL_FOLDER: resolve('.local/browser-mail'),
  FILE_FOLDER: resolve('.local/browser-files'),
  VISITOR_ADDRESS_HEADER: 'x-forwarded-for',
};

export const PASSWORD = 'Harbour2026';
