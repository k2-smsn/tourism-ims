import { openDocument } from '@/modules/travelers';
import { fileAnswer } from '../../../_lib/file-answer';
import { signedIn } from '../../../_lib/session';

export async function GET(_: Request, { params }: RouteContext<'/files/documents/[id]'>): Promise<Response> {
  const actor = await signedIn();
  if (!actor) return new Response('There is nothing here.', { status: 404 });
  const { id } = await params;
  return fileAnswer(() => openDocument(actor, id));
}
