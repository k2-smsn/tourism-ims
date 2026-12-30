import { spawn } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

// Proves that the tests of a module can fail. Every check in the module is taken out, one at a time and each in its
// own copy of the code, and at least one test has to notice. An untouched copy runs first: when that one fails, the
// other results mean nothing.
//
// Usage: npx tsx tools/remove-checks.ts <module> [words of the test files, the module name by default]
// It needs the server of `tools/test-postgres.ts`.

const [module = '', ...words] = process.argv.slice(2);
const tests = words.length > 0 ? words : [module];
const folder = join('src', 'modules', module);
const copies = join('.local', 'checks', module);

const kinds = [
  { name: 'refusal', find: /throw new Refusal\(/g, replace: 'void new Refusal(' },
  { name: 'permission', find: /^( *)require(?:Permission|OneOf)\(/gm, replace: '$1void (' },
  { name: 'lock', find: /\.for\('(?:no key )?update'[^)]*\)/g, replace: '' },
  // The message for something that is there already, which is found by the name of a rule in the database.
  { name: 'duplicate', find: /\b\w+_\w+(: \[(?:'[A-Z][^']*\.'|same\w+))/g, replace: 'no_such_rule$1' },
];

interface Removal {
  label: string;
  file: string;
  text: string;
}

async function findRemovals(): Promise<Removal[]> {
  const removals: Removal[] = [];
  for (const file of (await readdir(folder)).filter((name) => name.endsWith('.ts'))) {
    const text = await readFile(join(folder, file), 'utf8');
    for (const { name, find, replace } of kinds) {
      for (const match of text.matchAll(find)) {
        const line = text.slice(0, match.index).split('\n').length;
        const changed = match[0].replace(new RegExp(find.source, 'm'), replace);
        removals.push({
          label: `${file}:${line} ${name}  ${text.split('\n')[line - 1]?.trim().slice(0, 90)}`,
          file,
          text: text.slice(0, match.index) + changed + text.slice(match.index + match[0].length),
        });
      }
    }
  }
  return removals;
}

async function testsPass(name: string, removal?: Removal): Promise<boolean> {
  const copy = join(copies, name);
  await mkdir(copy, { recursive: true });
  await cp('src', join(copy, 'src'), { recursive: true });
  if (removal) await writeFile(join(copy, folder, removal.file), removal.text);
  const run = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--bail=1', '--maxWorkers=2', ...tests], {
    env: { ...process.env, SOURCE_FOLDER: join(copy, 'src'), TEST_POSTGRES_PORT: '54331' },
    stdio: 'ignore',
  });
  const code = await new Promise((done) => run.on('exit', done));
  await rm(copy, { recursive: true, force: true });
  return code === 0;
}

const removals = await findRemovals();
if (!(await testsPass('untouched'))) {
  console.log('The untouched copy fails, so the setup is wrong.');
  process.exit(1);
}

const unnoticed: string[] = [];
const waiting = [...removals.entries()];
const atOnce = Math.max(1, Math.floor(availableParallelism() / 2));
await Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [index, removal] = next;
      if (await testsPass(String(index), removal)) unnoticed.push(removal.label);
    }
  }),
);
console.log(`${module}: ${removals.length} checks removed, ${removals.length - unnoticed.length} noticed.`);
for (const label of unnoticed) console.log(`  unnoticed  ${label}`);
