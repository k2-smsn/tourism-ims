import { readdir, readFile } from 'node:fs/promises';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { jobs } from '@/jobs';

// A module has two entrances. Through `index.ts`, a function is told who is asking, or gets the database that only another
// module can give it. Through `system.ts` come the functions that nobody asks for, and pages cannot reach that one.

const DOORS = ['Actor', 'Visitor', 'Queries', 'Change'];

// These take neither. A new function belongs here only for one of these reasons.
const open: Record<string, readonly string[]> = {
  'Everybody may know the answer': [
    'catalog.findPublishedService', 'catalog.listPublishedServices', 'departures.bookableDepartures', 'showcase.findShownTrip', 'showcase.readShowcase',
  ],
  'It finds out who is asking': ['access.permissionsOf', 'identity.findActor', 'identity.findLink', 'identity.rememberBrowser'],
  'It only thinks about its values': ['bookings.isActive', 'bookings.lastDayToForget', 'bookings.requireActive', 'files.readUpload', 'reports.datesOf'],
  'Pages cannot use this module': ['audit.findTampering', 'files.openFile', 'files.storeFile', 'notifications.tellAbout'],
};

// The functions of the clock run by themselves. These are started by hand or by a tool.
const byHand = ['identity.inviteFirstAdministrator'];

const folder = `${process.env.SOURCE_FOLDER ?? 'src'}/modules`;
const modules = await readdir(folder);

// The type of the first value that each function of a module takes, as it is written.
async function firstTypes(module: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const file of (await readdir(`${folder}/${module}`)).filter((name) => name.endsWith('.ts'))) {
    const source = ts.createSourceFile(file, await readFile(`${folder}/${module}/${file}`, 'utf8'), ts.ScriptTarget.Latest);
    const note = (name: ts.Node | undefined, work: ts.Node | undefined) => {
      if (!name || !ts.isIdentifier(name) || !work || !(ts.isFunctionDeclaration(work) || ts.isArrowFunction(work))) return;
      found.set(name.text, work.parameters[0]?.type?.getText(source) ?? 'nothing');
    };
    source.forEachChild((node) => {
      if (ts.isFunctionDeclaration(node)) note(node.name, node);
      if (ts.isVariableStatement(node)) for (const { name, initializer } of node.declarationList.declarations) note(name, initializer);
    });
  }
  return found;
}

const functionsOf = async (module: string, entrance: 'index' | 'system') => {
  const files = await readdir(`${folder}/${module}`);
  if (!files.includes(`${entrance}.ts`)) return [];
  const exported = (await import(`@/modules/${module}/${entrance}.ts`)) as Record<string, unknown>;
  return Object.entries(exported).filter(([, value]) => typeof value === 'function') as [string, () => Promise<number>][];
};

it('every function of a module is told who asks, or needs the database of a change', async () => {
  const withoutDoor: string[] = [];
  let total = 0;
  for (const owner of modules) {
    const types = await firstTypes(owner);
    for (const [name] of await functionsOf(owner, 'index')) {
      total += 1;
      const first = types.get(name);
      if (!first) throw new Error(`Where ${owner}.${name} is written was not found.`);
      if (!DOORS.includes(first)) withoutDoor.push(`${owner}.${name}`);
    }
  }
  expect(total).toBeGreaterThan(150);
  expect(withoutDoor.sort()).toEqual(Object.values(open).flat().sort());
});

it('everything that nobody asks for runs by the clock, or is started by hand', async () => {
  const scheduled = new Set<unknown>(Object.values(jobs));
  const waiting: string[] = [];
  for (const owner of modules) {
    for (const [name, work] of await functionsOf(owner, 'system')) if (!scheduled.delete(work)) waiting.push(`${owner}.${name}`);
  }
  expect(waiting).toEqual(byHand);
  expect(scheduled.size, 'jobs that no module offers').toBe(0);
});
