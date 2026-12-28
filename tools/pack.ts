import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';

// Runs in the shell that the web adapter for Lambda starts. The adapter passes every request on to this port.
const START = `#!/bin/bash
export HOSTNAME=0.0.0.0 PORT="\${AWS_LWA_PORT:-8080}"
exec node server.js
`;

// Puts together what AWS runs, from the last `npm run build`: `web` answers requests, `jobs` and `examples` are called by
// a timer, and `static` holds the files that are the same for everybody.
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
  const settings = { bundle: true, platform: 'node', target: 'node24', minify: true, keepNames: true, legalComments: 'none', logLevel: 'warning' } as const;
  await build({ ...settings, entryPoints: ['src/jobs/handler.ts'], outfile: join(folder, 'jobs', 'index.cjs'), format: 'cjs', external: ['pg-native'] });
  // This one makes a whole database, so it brings the files that describe the tables, in the same places as here.
  await build({
    ...settings,
    entryPoints: ['tools/start-over-handler.ts'],
    outfile: join(folder, 'examples', 'tools', 'index.mjs'),
    format: 'esm',
    external: ['pg-native', 'embedded-postgres'],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  await cp('db', join(folder, 'examples', 'db'), { recursive: true });
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('tools/pack.ts')) {
  const folder = join('.local', 'package');
  await pack(folder);
  console.log(`Packed ${(await readdir(folder)).join(', ')} into ${folder}.`);
}
