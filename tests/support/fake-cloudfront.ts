import { readFile } from 'node:fs/promises';
import { createServer, request as ask } from 'node:http';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

// Stands in front of the packed app the way CloudFront does: static files come from their own place, and every other
// request carries the secret, the address of the website and the address of the visitor.
export async function startFakeCloudFront({ port, app, files, secret }: { port: number; app: number; files: string; secret: string }) {
  const code = await readFile('infra/terraform/visitor.js', 'utf8');
  const visitor = runInNewContext(`${code}; handler`) as (event: unknown) => { headers: Record<string, { value: string }> };

  const server = createServer(async (request, response) => {
    const path = (request.url ?? '/').replace(/\?.*/, '');
    if (path.startsWith('/_next/static/')) {
      const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'application/octet-stream';
      const file = await readFile(join(files, path)).catch(() => null);
      response.writeHead(file ? 200 : 404, { 'Content-Type': type }).end(file ?? '');
      return;
    }
    const received = Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name, { value: String(value) }]));
    const { headers: passedOn } = visitor({ request: { headers: received }, viewer: { ip: '203.0.113.7' } });
    const headers = {
      ...Object.fromEntries(Object.entries(passedOn).map(([name, { value }]) => [name, value])),
      host: 'abc.lambda-url.ap-southeast-2.on.aws',
      'x-front-door': secret,
      // Lambda adds these, and the app behind it then believes that it is asked over https.
      'x-forwarded-proto': 'https',
      'x-forwarded-port': '443',
      'x-forwarded-for': '203.0.113.7',
    };
    const inside = ask({ host: '127.0.0.1', port: app, path: request.url, method: request.method, headers }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    });
    inside.on('error', () => (response.headersSent ? response.destroy() : response.writeHead(502).end()));
    request.pipe(inside);
  });
  await new Promise<void>((done) => server.listen(port, 'localhost', done));
  return {
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
