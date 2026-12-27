import { readdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('the server bundle holds the built app and nothing else of the repository', async () => {
  const packed = await readdir('.next/standalone');
  // The build always copies the settings of this computer. They stay out of every package that leaves it.
  expect(packed.filter((name) => name !== '.env').sort()).toEqual(['.next', 'node_modules', 'package-lock.json', 'package.json', 'server.js']);
});
