import { readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

// Puts the static files of the last package into the bucket that CloudFront reads. Files of older versions stay,
// because a page that is still open somewhere may ask for them.
const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export async function uploadStatic(folder: string, bucket: string): Promise<number> {
  const client = new S3Client({});
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  for (const file of files) {
    const path = join(file.parentPath, file.name);
    const type = TYPES[extname(file.name)];
    if (!type) throw new Error(`Which type is ${file.name}? Add its ending to the list.`);
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: path.slice(folder.length + 1).replaceAll('\\', '/'),
        Body: await readFile(path),
        ContentType: type,
        // The name of every file changes with its contents.
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }
  return files.length;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('tools/upload-static.ts')) {
  const [bucket] = process.argv.slice(2);
  if (!bucket) throw new Error('Name the bucket, such as `npm run upload:static -- my-bucket`.');
  console.log(`Uploaded ${await uploadStatic(join('.local', 'package', 'static'), bucket)} files.`);
}
