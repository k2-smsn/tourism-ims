import type { TestProject } from 'vitest/node';
import { addressOf, applyChanges, password, prepareAppRole, startPostgres, withClient } from '../../tools/postgres';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresPort: number;
    template: string;
  }
}

// The test data is thrown away, so the server does not wait for the disk.
const QUICK = ['fsync', 'synchronous_commit', 'full_page_writes'].flatMap((name) => ['-c', `${name}=off`]);

// Starts one PostgreSQL for all test files and prepares an empty database that each file copies. A run that is given
// `TEST_POSTGRES_PORT` uses the server of another run and only makes its own template.
export default async function setup(project: TestProject) {
  const shared = process.env.TEST_POSTGRES_PORT;
  const port = Number(shared ?? 54330);
  const server = shared ? null : await startPostgres('.local/test-postgres', port, QUICK);
  const template = `template_${process.pid}`;

  await withClient(addressOf(port, 'postgres'), async (client) => {
    if (!shared) {
      const { rows } = await client.query<{ datname: string }>(
        "SELECT datname FROM pg_database WHERE datname LIKE 'template\\_%' OR datname LIKE 'test\\_%'",
      );
      for (const { datname } of rows) await client.query(`DROP DATABASE "${datname}" WITH (FORCE)`);
    }
    await client.query(`CREATE DATABASE "${template}"`);
  });
  await applyChanges(addressOf(port, template));
  await prepareAppRole(addressOf(port, template), { password });

  project.provide('postgresPort', port);
  project.provide('template', template);

  return async () => {
    await withClient(addressOf(port, 'postgres'), (client) => client.query(`DROP DATABASE "${template}" WITH (FORCE)`));
    await server?.stop();
  };
}
