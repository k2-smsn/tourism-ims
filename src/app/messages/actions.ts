'use server';

import { redirect } from 'next/navigation';
import { openMessage, readAllMessages, sendAnnouncement } from '@/modules/notifications';
import type { FormState } from '@/ui/form';
import { answer } from '../_lib/form';
import { requireActor } from '../_lib/session';

export async function openMessageAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ messageId }) => redirect(await openMessage(actor, { messageId })));
}

export async function readAllMessagesAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, () => readAllMessages(actor));
}

export async function sendAnnouncementAction(_: FormState, form: FormData): Promise<FormState> {
  const actor = await requireActor();
  return answer(form, async ({ audience, title, text }) => {
    await sendAnnouncement(actor, { audience, title, text });
  });
}
