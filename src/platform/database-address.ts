import type { ClientConfig } from 'pg';
import { environment } from './environment';

// How to reach the database. With a token of AWS the connection has to be encrypted, and the certificate is checked.
// Every new connection asks for a new token, because one is only valid for 15 minutes. Making it needs no request.
export function databaseSettings(address = environment.databaseUrl): ClientConfig {
  if (environment.databaseSignIn === 'password') return { connectionString: address };
  const { hostname, port, username, pathname } = new URL(address);
  const target = { hostname, port: Number(port || 5432), username: decodeURIComponent(username) };
  return {
    host: target.hostname,
    port: target.port,
    user: target.username,
    database: decodeURIComponent(pathname.slice(1)),
    ssl: true,
    password: async () => {
      const { Signer } = await import('@aws-sdk/rds-signer');
      return new Signer(target).getAuthToken();
    },
  };
}
