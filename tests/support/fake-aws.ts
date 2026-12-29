import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

// Answers like the few services of AWS that the app uses, so the real libraries can be tested on this machine.
export interface FakeAws {
  files: Map<string, Buffer>;
  // The type that each file was sent with.
  types: Map<string, string>;
  mails: Record<string, unknown>[];
  secrets: Map<string, string>;
  // The services that refuse everything at the moment.
  down: Set<'s3' | 'ses' | 'ssm'>;
  asked: string[];
  settings: Record<string, string>;
  stop(): Promise<void>;
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

export async function startFakeAws(): Promise<FakeAws> {
  const fake = { files: new Map(), types: new Map(), mails: [], secrets: new Map(), down: new Set(), asked: [] } as unknown as Omit<FakeAws, 'stop' | 'settings'>;
  const times = new Map<string, Date>();
  const server = createServer(async (request, response) => {
    const body = await bodyOf(request);
    const path = (request.url ?? '').replace(/\?.*/, '');
    const answer = (status: number, content: string | Buffer = '', type = 'application/json') => {
      response.writeHead(status, { 'Content-Type': type });
      response.end(content);
    };
    const target = request.headers['x-amz-target'];
    const service = target ? 'ssm' : path.startsWith('/v2/email') ? 'ses' : 's3';
    fake.asked.push(`${service} ${request.method} ${path}`);
    // Every request is signed, as AWS wants it.
    if (!request.headers.authorization?.startsWith('AWS4-HMAC-SHA256')) return answer(403, '{}');
    if (fake.down.has(service)) {
      return service === 's3'
        ? answer(403, '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>', 'application/xml')
        : answer(400, JSON.stringify({ __type: 'AccessDeniedException', message: 'Access Denied' }));
    }
    if (service === 'ses') {
      fake.mails.push(JSON.parse(body.toString()));
      return answer(200, JSON.stringify({ MessageId: 'one' }));
    }
    if (service === 'ssm') {
      const { Name } = JSON.parse(body.toString()) as { Name: string };
      const Value = fake.secrets.get(Name);
      return Value === undefined ? answer(400, JSON.stringify({ __type: 'ParameterNotFound' })) : answer(200, JSON.stringify({ Parameter: { Name, Value } }));
    }
    if (request.method === 'PUT') {
      fake.files.set(path, body);
      fake.types.set(path, request.headers['content-type'] ?? '');
      times.set(path, new Date());
    }
    if (request.method === 'DELETE') fake.files.delete(path);
    if (request.url?.includes('list-type=2')) {
      const bucket = `/${path.split('/')[1]}/`;
      const inside = [...fake.files.keys()].filter((name) => name.startsWith(bucket));
      const contents = inside.map((name) => `<Contents><Key>${name.slice(bucket.length)}</Key><LastModified>${times.get(name)?.toISOString()}</LastModified></Contents>`);
      return answer(200, `<ListBucketResult><IsTruncated>false</IsTruncated>${contents.join('')}</ListBucketResult>`, 'application/xml');
    }
    if (request.method !== 'GET') return answer(request.method === 'DELETE' ? 204 : 200);
    const file = fake.files.get(path);
    if (!file) return answer(404, '<Error><Code>NoSuchKey</Code><Message>Nothing here</Message></Error>', 'application/xml');
    return answer(200, file, 'application/octet-stream');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return Object.assign(fake, {
    // These settings of the libraries send every request here, and the keys open nothing anywhere else.
    settings: {
      AWS_ENDPOINT_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      AWS_REGION: 'ap-southeast-2',
      AWS_ACCESS_KEY_ID: 'made-up',
      AWS_SECRET_ACCESS_KEY: 'made-up',
      AWS_MAX_ATTEMPTS: '1',
    },
    async stop() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    },
  });
}
