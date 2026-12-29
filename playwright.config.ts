import { availableParallelism } from 'node:os';
import { defineConfig, devices } from '@playwright/test';
import { site } from './tests/browser/settings';

const alone = /withheld\.test\.ts/;

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: Math.min(4, availableParallelism()),
  // On GitHub, a failed test is also shown next to the change.
  reporter: process.env.CI ? [['line'], ['github']] : 'line',
  use: { baseURL: site, trace: 'retain-on-failure' },
  projects: [
    { name: 'computer', use: { ...devices['Desktop Chrome'] }, testIgnore: alone },
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/, testIgnore: alone },
    // This one changes what everybody of a role may do, so it waits until the others are done.
    { name: 'alone', use: { ...devices['Desktop Chrome'] }, testMatch: alone, dependencies: ['computer', 'phone'] },
  ],
  webServer: { command: 'npx tsx tests/browser/serve.ts', url: `${site}/sign-in`, reuseExistingServer: true, timeout: 60_000 },
});
