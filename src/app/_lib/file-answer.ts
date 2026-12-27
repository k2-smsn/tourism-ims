import 'server-only';
import type { StoredFile } from '@/platform/files';
import { Refusal } from '@/platform/refusal';

// Sends a private file. It is shown and never run, and no browser or network keeps a copy.
export async function fileAnswer(open: () => Promise<StoredFile>): Promise<Response> {
  try {
    const { type, bytes } = await open();
    return new Response(bytes, {
      headers: {
        'Content-Type': type,
        'Content-Disposition': 'inline',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; sandbox",
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    if (error instanceof Refusal) return new Response('There is nothing here.', { status: 404 });
    throw error;
  }
}
