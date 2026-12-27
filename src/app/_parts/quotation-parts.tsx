import type { QuotationView } from '@/modules/quotations';
import { addDays, today } from '@/platform/clock';
import { showMoney } from '@/platform/money';
import { plural, showDates, showMoment } from '@/platform/words';
import { Field, TextArea } from '@/ui/field';
import { Facts, Panel, PanelBody } from '@/ui/panel';

export function QuotationFields({ days }: { days: number }) {
  return (
    <>
      <Field name="startsOn" label="First day" type="date" min={addDays(today(), 1)} max={addDays(today(), 730)} required />
      <Field name="days" label="How many days?" inputMode="numeric" defaultValue={String(days)} required maxLength={2} />
      <Field name="people" label="How many people?" inputMode="numeric" required maxLength={3} />
      <TextArea name="wishes" label="What do you have in mind?" hint="Places, food, pace, budget. Everything helps." required maxLength={2000} rows={5} />
    </>
  );
}

export function QuotationFacts({ quotation }: { quotation: QuotationView }) {
  const { startsOn, endsOn, people, wishes, plan, amount, validUntil, declineReason, state } = quotation;
  return (
    <>
      {amount !== null && (
        <Panel title="The price">
          <Facts
            facts={[
              { label: `For ${plural(people, 'person', 'people')}`, value: showMoney(amount) },
              ...(validUntil && (state === 'sent' || state === 'expired') ? [{ label: state === 'sent' ? 'Valid until' : 'Was valid until', value: showMoment(validUntil) }] : []),
            ]}
          />
        </Panel>
      )}
      {plan && (
        <Panel title="The plan">
          <PanelBody>
            <p className="whitespace-pre-line">{plan}</p>
          </PanelBody>
        </Panel>
      )}
      <Panel title="What was asked for">
        <Facts
          facts={[
            { label: 'Dates', value: showDates(startsOn, endsOn) },
            { label: 'People', value: people },
            { label: 'Wishes', value: <span className="whitespace-pre-line">{wishes}</span> },
            ...(declineReason ? [{ label: 'Declined because', value: declineReason }] : []),
          ]}
        />
      </Panel>
    </>
  );
}
