import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // `tools/remove-checks.ts` runs the same tests against a changed copy of the code.
  resolve: { alias: { '@': resolve(process.env.SOURCE_FOLDER ?? 'src') } },
  test: {
    include: ['tests/modules/**/*.test.ts'],
    globalSetup: ['tests/support/server.ts'],
    setupFiles: ['tests/support/own-database.ts'],
    pool: 'forks',
    maxWorkers: Math.min(5, availableParallelism()),
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
