import { readFile } from 'node:fs/promises';
import { createServer, request as ask } from 'node:http';
import { join } from 'node:path';

// Stands in front of the packed app the way CloudFront does: static files come from their own place, and every other
// request carries the secret, the address of the website and the address of the visitor.
export async function startFakeCloudFront({ port, app, files, secret }: { port: number; app: number; files: string; secret: string }) {
  const server = createServer(async (request, response) => {
    const path = (request.url ?? '/').replace(/\?.*/, '');
    if (path.startsWith('/_next/static/')) {
      const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'application/octet-stream';
      const file = await readFile(join(files, path)).catch(() => null);
      response.writeHead(file ? 200 : 404, { 'Content-Type': type }).end(file ?? '');
      return;
    }
    const headers = {
      ...request.headers,
      host: 'abc.lambda-url.ap-southeast-2.on.aws',
      'x-forwarded-host': request.headers.host,
      'x-visitor-address': '203.0.113.7',
      'x-front-door': secret,
    };
    const inside = ask({ host: '127.0.0.1', port: app, path: request.url, method: request.method, headers }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    });
    inside.on('error', () => response.writeHead(502).end());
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
