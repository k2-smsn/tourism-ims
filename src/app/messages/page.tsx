import type { Metadata } from 'next';
import { AUDIENCES, listMessages, type MessageView } from '@/modules/notifications';
import { showMoment } from '@/platform/words';
import { classes } from '@/ui/classes';
import { Field, SelectField, TextArea } from '@/ui/field';
import { Form, SubmitButton } from '@/ui/form';
import { Empty, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { pageNumber } from '../_lib/query';
import { requireActor } from '../_lib/session';
import { Pages } from '../_parts/filters';
import { PageTitle, SignedInFrame } from '../_parts/signed-in-frame';
import { openMessageAction, readAllMessagesAction, sendAnnouncementAction } from './actions';

export const metadata: Metadata = { title: 'Messages' };

const audienceNames = { everybody: 'Everybody', customers: 'Customers', staff: 'Staff' };

export default async function MessagesPage({ searchParams }: PageProps<'/messages'>) {
  const actor = await requireActor();
  const query = await searchParams;
  const { messages, unread, page, pages } = await listMessages(actor, { page: pageNumber(query) });
  return (
    <SignedInFrame actor={actor}>
      <PageTitle
        intro={unread > 0 ? `${unread} new` : undefined}
        action={
          <div className="flex flex-wrap gap-3">
            {unread > 0 && (
              <Form action={readAllMessagesAction}>
                <SubmitButton look="quiet">Mark all as read</SubmitButton>
              </Form>
            )}
            {actor.permissions.has('announcements.send') && (
              <Sheet open="Write an announcement" title="Write an announcement" intro="It shows up in the messages of each person, and cannot be taken back." action={sendAnnouncementAction} submit="Send">
                <SelectField name="audience" label="Who reads it?" choose="Choose one" options={AUDIENCES.map((value) => ({ value, label: audienceNames[value] }))} required />
                <Field name="title" label="Title" autoComplete="off" required maxLength={120} />
                <TextArea name="text" label="Text" required maxLength={2000} rows={5} />
              </Sheet>
            )}
          </div>
        }
      >
        Messages
      </PageTitle>
      <div className="grid max-w-3xl gap-4">
        <Panel>
          {messages.length === 0 ? (
            <Empty title="No messages yet">News about your work and trips shows up here.</Empty>
          ) : (
            <Lines>
              {messages.map((message) => (
                <MessageLine key={`${message.id} ${message.readAt}`} message={message} />
              ))}
            </Lines>
          )}
        </Panel>
        <Pages path="/messages" query={query} page={page} pages={pages} />
      </div>
    </SignedInFrame>
  );
}

function MessageLine({ message }: { message: MessageView }) {
  const { id, title, text, path, readAt, createdAt } = message;
  const isNew = readAt === null;
  return (
    <li className="flex items-start gap-4 px-5 py-4">
      <span aria-hidden className={classes('mt-2 size-2.5 shrink-0 rounded-full', isNew && 'bg-accent')} />
      <div className="min-w-0 flex-1">
        <p className={isNew ? 'font-semibold' : 'font-medium'}>
          {isNew && <span className="sr-only">New: </span>}
          {title}
        </p>
        <p className="whitespace-pre-line break-words">{text}</p>
        <p className="mt-1 text-[0.9375rem] text-soft">{showMoment(createdAt)}</p>
      </div>
      {(path || isNew) && (
        <Form action={openMessageAction}>
          <input type="hidden" name="messageId" value={id} />
          <SubmitButton look="quiet" size="small">
            {path ? 'Open' : 'Mark as read'}
          </SubmitButton>
        </Form>
      )}
    </li>
  );
}
