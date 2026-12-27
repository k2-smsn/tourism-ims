import type { Metadata } from 'next';
import { listProofs } from '@/modules/payment-proofs';
import { showMoney } from '@/platform/money';
import { plural } from '@/platform/words';
import { Field, SelectField } from '@/ui/field';
import { Empty, Lines, Panel } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { pageNumber, valueOf } from '../../_lib/query';
import { requirePageFor } from '../../_lib/session';
import { Choices, Pages } from '../../_parts/filters';
import { ProofLine } from '../../_parts/money-parts';
import { PageTitle, SignedInFrame } from '../../_parts/signed-in-frame';
import { checkProofAction } from './actions';

export const metadata: Metadata = { title: 'Payments' };

const path = '/staff/payments';

export default async function PaymentsPage({ searchParams }: PageProps<'/staff/payments'>) {
  const actor = await requirePageFor('payments.view');
  const query = await searchParams;
  const { proofs, total, page, pages } = await listProofs(actor, { status: valueOf(query, 'status'), page: pageNumber(query) });
  const checks = actor.permissions.has('payments.check');
  return (
    <SignedInFrame actor={actor}>
      <PageTitle intro={checks ? 'Compare each receipt with the bank before you verify it.' : undefined}>Payments</PageTitle>
      <div className="grid max-w-4xl gap-4">
        <Choices
          path={path}
          query={query}
          name="status"
          label="State"
          options={[
            { value: '', label: 'To check' },
            { value: 'verified', label: 'Verified' },
            { value: 'rejected', label: 'Rejected' },
          ]}
        />
        <Panel note={plural(total, 'payment')}>
          {proofs.length === 0 ? (
            <Empty title="Nothing here" />
          ) : (
            <Lines>
              {proofs.map((proof) => (
                <ProofLine key={proof.id} proof={proof} title={proof.customer}>
                  {checks && proof.status === 'pending' && (
                    <Sheet open="Check" size="small" title={`${showMoney(proof.amount)} from ${proof.customer}`} intro={`Reference ${proof.reference}. Is the money in the account?`} action={checkProofAction} submit="Save">
                      <input type="hidden" name="proofId" value={proof.id} />
                      <SelectField
                        name="decision"
                        label="Answer"
                        choose="Choose one"
                        options={[
                          { value: 'verified', label: 'Yes, the money is here' },
                          { value: 'rejected', label: 'No, something is wrong' },
                        ]}
                        required
                      />
                      <Field name="reason" label="What is wrong?" hint="Only for a no. The customer reads it." maxLength={300} />
                    </Sheet>
                  )}
                </ProofLine>
              ))}
            </Lines>
          )}
        </Panel>
        <Pages path={path} query={query} page={page} pages={pages} />
      </div>
    </SignedInFrame>
  );
}
