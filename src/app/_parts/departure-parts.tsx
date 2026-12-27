import type { DepartureView, GroupMessage } from '@/modules/departures';
import { today } from '@/platform/clock';
import { showMoment } from '@/platform/words';
import { TextArea } from '@/ui/field';
import { Empty, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { completeDepartureAction, informGroupAction } from '../staff/departures/actions';

// The two steps of whoever leads a departure: writing to the group, and finishing the tour on its last day.
export function LeadButtons({ departure }: { departure: DepartureView }) {
  const hidden = <input type="hidden" name="departureId" value={departure.id} />;
  return (
    <>
      <Sheet open="Write to the group" look="quiet" size="small" title="Write to the group" intro="Everybody who booked this departure gets it." action={informGroupAction} submit="Send">
        {hidden}
        <TextArea name="text" label="Message" required maxLength={1000} />
      </Sheet>
      {today() >= departure.endsOn && (
        <Sheet open="Finish the tour" size="small" title="Finish the tour?" intro="Do this when everybody is back. It cannot be undone." action={completeDepartureAction} submit="The tour is over">
          {hidden}
        </Sheet>
      )}
    </>
  );
}

export function GroupMessages({ messages }: { messages: GroupMessage[] }) {
  return (
    <Panel title="Messages to the group">
      {messages.length === 0 ? (
        <Empty title="Nothing sent yet" />
      ) : (
        <Lines>
          {messages.map((message) => (
            <li key={message.id} className="px-5 py-3.5">
              <p className="whitespace-pre-line">{message.text}</p>
              <p className="mt-1 text-[0.9375rem] text-soft">
                {message.author}, {showMoment(message.sentAt)}
              </p>
            </li>
          ))}
        </Lines>
      )}
    </Panel>
  );
}
