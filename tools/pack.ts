import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';

// Runs in the shell that the web adapter for Lambda starts. The adapter passes every request on to this port.
const START = `#!/bin/bash
export HOSTNAME=127.0.0.1 PORT="\${AWS_LWA_PORT:-8080}"
exec node server.js
`;

// Puts together what AWS runs, from the last \`npm run build\`: \`web\` answers requests, \`jobs\` is called by the timer,
// and \`static\` holds the files that are the same for everybody.
export async function pack(folder: string): Promise<void> {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const web = join(folder, 'web');
  // The settings of this computer stay here. The tool for images works on one kind of computer only, and no page uses it.
  const leftOut = [join('.next', 'standalone', '.env'), join('node_modules', '@img'), join('node_modules', 'sharp')];
  // The build links some libraries by their place on this computer, so the files themselves are copied.
  await cp(join('.next', 'standalone'), web, { recursive: true, dereference: true, filter: (source) => !leftOut.some((path) => source.endsWith(path)) });
  // The tests put the static files next to the server. On AWS they come from a bucket.
  await rm(join(web, '.next', 'static'), { recursive: true, force: true });
  await writeFile(join(web, 'run.sh'), START);
  await cp(join('.next', 'static'), join(folder, 'static', '_next', 'static'), { recursive: true });
  await build({
    entryPoints: ['src/jobs/handler.ts'],
    outfile: join(folder, 'jobs', 'index.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    minify: true,
    keepNames: true,
    legalComments: 'none',
    external: ['pg-native'],
    logLevel: 'warning',
  });
}

if (process.argv[1] && import.meta.filename === (await import('node:path')).resolve(process.argv[1])) {
  const folder = join('.local', 'package');
  await pack(folder);
  console.log(`Packed ${(await readdir(folder)).join(', ')} into ${folder}.`);
}
