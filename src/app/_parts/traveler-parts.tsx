import type { Actor } from '@/modules/access';
import { DAYS_KEPT, isActive, type BookingView } from '@/modules/bookings';
import type { DocumentKind } from '@/modules/catalog';
import { PASSPORT_MONTHS } from '@/modules/readiness';
import { listTravelers, type TravelDocument, type TravelerView } from '@/modules/travelers';
import { today } from '@/platform/clock';
import { Refusal } from '@/platform/refusal';
import { plural, showDate } from '@/platform/words';
import { Field, FileField, SelectField, TextArea } from '@/ui/field';
import { Empty, Panel, PanelBody } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { documentNames, proofStates } from '../_lib/labels';
import { addTravelerAction, checkDocumentAction, editTravelerAction, removeTravelerAction, sendDocumentAction } from './traveler-actions';

interface Rights {
  // May enter details and send files. This is the customer, or staff for somebody who cannot do it online.
  enters: boolean;
  checks: boolean;
}

export async function TravelersPanel({ actor, booking }: { actor: Actor; booking: BookingView }) {
  const own = actor.permissions.has('trips.own');
  if (!own && !actor.permissions.has('travelers.check')) return null;
  let travelers: TravelerView[];
  try {
    travelers = await listTravelers(actor, booking.id);
  } catch (error) {
    // Somebody else works on this trip, and only that person sees passports.
    if (!(error instanceof Refusal)) throw error;
    return (
      <Panel title="Travelers">
        <PanelBody className="text-soft">{error.message}</PanelBody>
      </Panel>
    );
  }
  const active = isActive(booking);
  const rights: Rights = {
    enters: active && booking.startsOn > today() && (own || !booking.customer.online),
    checks: active && actor.permissions.has('travelers.check'),
  };
  const needed = booking.service.documents;
  // After the trip a document can be deleted already, and nobody has to send it again.
  const asks = active && booking.endsOn >= today();
  return (
    <Panel
      title="Travelers"
      note={`${travelers.length} of ${plural(booking.people, 'person', 'people')} listed`}
      action={
        rights.enters &&
        travelers.length < booking.people && (
          <Sheet key={travelers.length} open="Add a traveler" size="small" look={travelers.length === 0 ? 'main' : 'quiet'} title="Add a traveler" intro="As it is written in the passport or ID." action={addTravelerAction} submit="Add traveler">
            <input type="hidden" name="bookingId" value={booking.id} />
            <TravelerFields needed={needed} />
          </Sheet>
        )
      }
    >
      {travelers.length === 0 ? (
        <Empty title="Nobody is listed yet">{rights.enters ? 'Add everybody who travels, also yourself.' : undefined}</Empty>
      ) : (
        <ul className="divide-y divide-line">
          {travelers.map((traveler) => (
            <TravelerItem key={traveler.id} traveler={traveler} needed={needed} asks={asks} rights={rights} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TravelerFields({ traveler, needed }: { traveler?: TravelerView; needed: DocumentKind[] }) {
  return (
    <>
      <Field name="name" label="Full name" autoComplete="off" defaultValue={traveler?.name} required maxLength={80} />
      <Field name="birthdate" label="Birthdate" type="date" max={today()} defaultValue={traveler?.birthdate ?? ''} required />
      {needed.includes('passport') && (
        <>
          <Field name="passportNumber" label="Passport number" autoComplete="off" defaultValue={traveler?.passportNumber ?? ''} required maxLength={12} />
          <Field name="passportExpiresOn" label="Last day of the passport" type="date" min={today()} hint={`It has to last ${PASSPORT_MONTHS} months after the trip.`} defaultValue={traveler?.passportExpiresOn ?? ''} required />
        </>
      )}
      <Field name="emergencyContact" label="Who do we call in an emergency?" hint="A name and a phone number." autoComplete="off" defaultValue={traveler?.emergencyContact ?? ''} required maxLength={150} />
      <TextArea name="needs" label="Food, health, help" hint={`Only if the guide should know. It is deleted ${DAYS_KEPT} days after the trip.`} defaultValue={traveler?.needs ?? ''} maxLength={500} rows={2} />
    </>
  );
}

function TravelerItem({ traveler, needed, asks, rights }: { traveler: TravelerView; needed: DocumentKind[]; asks: boolean; rights: Rights }) {
  const documentOf = (kind: DocumentKind) => traveler.documents.find((one) => one.kind === kind);
  const hidden = <input type="hidden" name="travelerId" value={traveler.id} />;
  const facts = [
    traveler.birthdate && `Born ${showDate(traveler.birthdate)}`,
    traveler.passportNumber && `passport ${traveler.passportNumber} until ${showDate(traveler.passportExpiresOn ?? '')}`,
  ];
  return (
    <li className="grid gap-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-semibold">{traveler.name}</p>
          <p className="text-[0.9375rem] text-soft">{facts.filter(Boolean).join(', ') || 'The details were deleted after the trip.'}</p>
          {traveler.emergencyContact && <p className="text-[0.9375rem] text-soft">In an emergency: {traveler.emergencyContact}</p>}
          {traveler.needs && <p className="whitespace-pre-line text-[0.9375rem]">{traveler.needs}</p>}
        </div>
        {rights.enters && (
          <div className="flex gap-2">
            <Sheet key={JSON.stringify(traveler)} open="Edit" look="quiet" size="small" title={`Edit ${traveler.name}`} intro="After a new name, birthdate or passport, the documents are checked again." action={editTravelerAction} submit="Save">
              {hidden}
              <TravelerFields traveler={traveler} needed={needed} />
            </Sheet>
            <Sheet open="Remove" look="quiet" size="small" danger title={`Remove ${traveler.name}?`} intro="The documents of this person are deleted too." action={removeTravelerAction} submit="Remove">
              {hidden}
            </Sheet>
          </div>
        )}
      </div>
      {needed.filter((kind) => asks || documentOf(kind)).map((kind) => (
        <DocumentRow key={kind} traveler={traveler} kind={kind} document={documentOf(kind)} rights={rights} />
      ))}
    </li>
  );
}

function DocumentRow({ traveler, kind, document, rights }: { traveler: TravelerView; kind: DocumentKind; document?: TravelDocument; rights: Rights }) {
  const name = documentNames[kind];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-control bg-sunken px-4 py-2.5">
      <span className="min-w-0 flex-1 basis-32">
        <span className="block font-medium">{name}</span>
        {document?.reason && <span className="block text-[0.9375rem]">{document.reason}</span>}
      </span>
      {document && (
        <a href={`/files/documents/${document.id}`} target="_blank" rel="noreferrer" className="font-semibold underline decoration-accent decoration-2 underline-offset-4">
          Open
        </a>
      )}
      {document ? <Status tone={proofStates[document.status].tone}>{proofStates[document.status].label}</Status> : <Status tone="waiting">Missing</Status>}
      {rights.enters && document?.status !== 'verified' && (
        <Sheet key={document?.id ?? 'new'} open={document ? 'Replace' : 'Send'} look={document ? 'quiet' : 'main'} size="small" title={`${name} of ${traveler.name}`} intro={`A sharp photo or PDF where every line can be read. Only the staff who prepare this trip open it. It is deleted ${DAYS_KEPT} days after the trip, or after it is cancelled.`} action={sendDocumentAction} submit="Send the file">
          <input type="hidden" name="travelerId" value={traveler.id} />
          <input type="hidden" name="kind" value={kind} />
          <FileField name="file" label="File" hint="JPG, PNG or PDF, up to 4 MB." required />
        </Sheet>
      )}
      {rights.checks && document?.status === 'pending' && (
        <Sheet key={`check ${document.id}`} open="Check" size="small" title={`${name} of ${traveler.name}`} intro="Open the file and compare it with the details of the traveler." action={checkDocumentAction} submit="Save">
          <input type="hidden" name="documentId" value={document.id} />
          <SelectField
            name="decision"
            label="Answer"
            choose="Choose one"
            options={[
              { value: 'verified', label: 'It is right' },
              { value: 'rejected', label: 'Something is wrong' },
            ]}
            required
          />
          <Field name="reason" label="What is wrong?" hint="Only for a no. The customer reads it." maxLength={300} />
        </Sheet>
      )}
    </div>
  );
}
