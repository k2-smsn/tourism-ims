import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { databaseSettings } from './database-address';
import { Refusal } from './refusal';

export type Queries = Pick<NodePgDatabase, 'select' | '$count' | 'insert' | 'update' | 'delete' | 'execute'>;

export interface Change extends Queries {
  // Adds a last step to the change. It runs after the work and before anything is saved.
  beforeSaving(step: () => Promise<void>): void;
  // Adds work for after everything is saved, such as an email. When it fails, the change stays.
  afterSaving(step: () => Promise<unknown>): void;
}

// The pool is kept on `globalThis`, because the development server loads this file again after every edit.
const kept = globalThis as typeof globalThis & { islayaDatabase?: NodePgDatabase & { $client: Pool }; islayaLastUse?: number };

// A sleeping database needs up to half a minute to wake.
const LONGEST_WAIT = 50_000;
// The database closes a connection after a minute without work. A server that is paused between two requests does not
// hear of it, and its next query would fail. So after a quiet time it starts with new connections.
const QUIET = 45_000;

function connection() {
  const now = Date.now();
  if (kept.islayaDatabase && now - (kept.islayaLastUse ?? now) > QUIET) {
    // Work that is still going on keeps its connection until it is done.
    void kept.islayaDatabase.$client.end();
    delete kept.islayaDatabase;
  }
  kept.islayaLastUse = now;
  if (!kept.islayaDatabase) {
    const pool = new Pool({ ...databaseSettings(), max: 10, connectionTimeoutMillis: LONGEST_WAIT });
    // A database that restarts or goes to sleep closes connections that nobody uses. Without a listener that would stop
    // the whole app. The next query opens a new one. Only the message is logged, because the error holds the password.
    pool.on('error', (error) => console.error(`A database connection was closed. ${error.message}`));
    kept.islayaDatabase = hidingValues(drizzle(pool));
  }
  return kept.islayaDatabase;
}

// A change holds one connection. If it asked for a second one, enough changes at the same moment would hold all of them
// and wait for each other for ever.
const changing = new AsyncLocalStorage<true>();

export function database(): Queries {
  if (changing.getStore()) throw new Error('This runs inside a change, so it has to use the connection of that change.');
  return connection();
}

// Says whether the database answers in this time. Asking also wakes it, and it goes on waking after a false.
export async function answersWithin(milliseconds: number): Promise<boolean> {
  const answer = connection().execute(sql`SELECT 1`).then(() => true, () => false);
  let timer: NodeJS.Timeout | undefined;
  const patience = new Promise<boolean>((done) => (timer = setTimeout(done, milliseconds, false)));
  return Promise.race([answer, patience]).finally(() => clearTimeout(timer));
}

export async function closeDatabase(): Promise<void> {
  const closing = kept.islayaDatabase;
  // It is forgotten before the wait, so nobody uses it or closes it again in the meantime.
  delete kept.islayaDatabase;
  await closing?.$client.end();
}

const DEADLOCK = '40P01';
const UNIQUE_VIOLATION = '23505';

// What a person reads when something is there already. Each message, with the field it is about, belongs to one rule of a
// table and is found by the name of that rule. A rule without a message here is a fault of the system.
export type Duplicates = Record<string, [message: string, field?: string]>;

function whatPostgresSaid(error: unknown): { code?: string; constraint?: string } {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return (cause as { code?: string; constraint?: string } | undefined) ?? {};
}

// What went wrong, without the values. The original error repeats them, and a passport number does not belong in a log.
class FailedQuery extends Error {
  readonly code: string | undefined;
  constructor(error: DrizzleQueryError) {
    const { code } = whatPostgresSaid(error);
    // Codes that begin with 22 are about a value that is wrong in itself, and PostgreSQL repeats it in the message.
    const reason = code?.startsWith('22') ? `A value was refused with code ${code}.` : (error.cause?.message ?? 'The query failed.');
    super(`${reason} The query was: ${error.query}`);
    this.code = code;
  }
}

const withoutValues = (error: unknown) => (error instanceof DrizzleQueryError ? new FailedQuery(error) : error);

// A query outside a change fails without its values too. A change has a session of its own and hides them in `save`.
function hidingValues<Database extends NodePgDatabase>(all: Database): Database {
  const { session } = all._;
  const prepare = session.prepareQuery.bind(session);
  session.prepareQuery = (...query) => {
    const prepared = prepare(...query);
    const execute = prepared.execute.bind(prepared);
    prepared.execute = async (...values) => {
      try {
        return await execute(...values);
      } catch (error) {
        throw withoutValues(error);
      }
    };
    return prepared;
  };
  return all;
}

// Runs a group of changes as one unit: all of them are saved, or none.
// Lock a record first and then read what the decision depends on, because a value read before the lock may be old.
export async function change<Result>(work: (tx: Change) => Promise<Result>, duplicates: Duplicates = {}): Promise<Result> {
  const afterwards: (() => Promise<unknown>)[] = [];
  const result = await save(work, afterwards, duplicates);
  for (const step of afterwards) {
    try {
      await step();
    } catch (error) {
      console.error('Work after a saved change failed.', error);
    }
  }
  return result;
}

async function save<Result>(work: (tx: Change) => Promise<Result>, afterwards: (() => Promise<unknown>)[], duplicates: Duplicates): Promise<Result> {
  if (changing.getStore()) throw new Error('A change cannot start inside another one.');
  try {
    return await changing.run(true, () => connection().transaction(async (transaction) => {
      const lastSteps: (() => Promise<void>)[] = [];
      const tx: Change = Object.assign(transaction, {
        beforeSaving: (step: () => Promise<void>) => void lastSteps.push(step),
        afterSaving: (step: () => Promise<unknown>) => void afterwards.push(step),
      });
      const result = await work(tx);
      for (const step of lastSteps) await step();
      return result;
    }));
  } catch (error) {
    const { code, constraint = '' } = whatPostgresSaid(error);
    if (code === DEADLOCK) throw new Refusal('Someone else changed this at the same moment. Please try again.');
    const known = code === UNIQUE_VIOLATION && duplicates[constraint];
    if (known) throw new Refusal(...known);
    throw withoutValues(error);
  }
}
