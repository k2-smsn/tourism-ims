import { startPostgres } from './postgres';

// Keeps a PostgreSQL open for many test runs: start this, then run the tests with `TEST_POSTGRES_PORT=54331`.
// The data is thrown away, so the server does not wait for the disk.
const quick = ['fsync', 'synchronous_commit', 'full_page_writes'].flatMap((name) => ['-c', `${name}=off`]);
const server = await startPostgres('.local/shared-test-postgres', 54331, [...quick, '-c', 'max_connections=200']);
console.log('PostgreSQL for tests is ready on port 54331.');
process.on('SIGINT', () => void server.stop().then(() => process.exit()));
setInterval(() => {}, 60_000);
