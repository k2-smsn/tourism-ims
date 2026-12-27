import type { ReactNode } from 'react';
import type { Balance, InvoiceView } from '@/modules/billing';
import type { Proof } from '@/modules/payment-proofs';
import { readSettings } from '@/modules/settings';
import { showMoney } from '@/platform/money';
import { showDate, showDay } from '@/platform/words';
import { Field, FileField } from '@/ui/field';
import { Facts, Line, Lines, Panel, type Fact } from '@/ui/panel';
import { Sheet } from '@/ui/sheet';
import { Status } from '@/ui/status';
import { proofStates } from '../_lib/labels';
import { sendProofAction } from '../my-trips/actions';

const inPesos = (amount: number) => (amount / 100).toFixed(2);

// What the next payment has to be: the rest of the down payment first, and then everything that is left.
function nextAmount({ downPayment }: { downPayment: number }, { owed, waiting, paid, covered }: Balance): number {
  return covered ? owed - waiting : Math.min(owed - waiting, Math.max(100, downPayment - paid - waiting));
}

export async function PaySheet({ invoice, balance }: { invoice: { id: number; downPayment: number }; balance: Balance }) {
  if (balance.owed - balance.waiting <= 0) return null;
  const { paymentInstructions } = await readSettings();
  return (
    <Sheet
      open="Send a payment"
      title="Send a payment"
      intro={
        <>
          Send the money to this account, then show us the receipt.
          <span className="mt-3 block whitespace-pre-line rounded-control bg-sunken px-4 py-3 font-semibold text-ink">{paymentInstructions}</span>
        </>
      }
      action={sendProofAction}
      submit="Send the receipt"
    >
      <input type="hidden" name="invoiceId" value={invoice.id} />
      <Field
        name="amount"
        label="Amount in pesos"
        inputMode="decimal"
        defaultValue={inPesos(nextAmount(invoice, balance))}
        hint={`${showMoney(balance.owed - balance.waiting)} is left in total.`}
        required
      />
      <Field name="reference" label="Reference number" hint="It is on the receipt of your bank or wallet." autoComplete="off" required maxLength={60} />
      <FileField name="file" label="Photo or PDF of the receipt" hint="JPG, PNG or PDF, up to 4 MB." required />
    </Sheet>
  );
}

export function balanceFacts({ total, paid, waiting, owed, refunding, refunded, dueOn }: Balance): Fact[] {
  return [
    { label: 'Price', value: showMoney(total) },
    { label: 'Paid', value: showMoney(paid) },
    ...(waiting > 0 ? [{ label: 'Being checked', value: showMoney(waiting) }] : []),
    ...(refunding > 0 ? [{ label: 'Going back', value: showMoney(refunding) }] : []),
    ...(refunded > 0 ? [{ label: 'Sent back', value: showMoney(refunded) }] : []),
    { label: 'Left to pay', value: dueOn ? `${showMoney(owed)}, by ${showDate(dueOn)}` : showMoney(owed) },
  ];
}

export function BalancePanel({ balance, action }: { balance: Balance; action?: ReactNode }) {
  return (
    <Panel title="Money" action={action}>
      <Facts facts={balanceFacts(balance)} />
    </Panel>
  );
}

export function PriceLines({ invoice }: { invoice: InvoiceView }) {
  return (
    <Panel title="What the price is made of">
      <Facts facts={invoice.lines.map((line) => ({ label: line.label, value: showMoney(line.amount) }))} />
    </Panel>
  );
}

export function ProofLine({ proof, title, children }: { proof: Proof; title?: string; children?: ReactNode }) {
  const { tone, label } = proofStates[proof.status];
  return (
    <Line className="justify-between">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-semibold">{title ?? showMoney(proof.amount)}</span>
        <span className="block text-[0.9375rem] text-soft">
          {title && `${showMoney(proof.amount)}, `}reference {proof.reference}, sent {showDay(proof.createdAt)}
        </span>
        {proof.reason && <span className="block text-[0.9375rem]">{proof.reason}</span>}
      </span>
      <a href={`/files/payments/${proof.id}`} target="_blank" rel="noreferrer" className="font-semibold underline decoration-accent decoration-2 underline-offset-4">
        Receipt
      </a>
      <Status tone={tone}>{label}</Status>
      {children}
    </Line>
  );
}

export function ProofsPanel({ proofs }: { proofs: Proof[] }) {
  if (proofs.length === 0) return null;
  return (
    <Panel title="Payments">
      <Lines>
        {proofs.map((proof) => (
          <ProofLine key={proof.id} proof={proof} />
        ))}
      </Lines>
    </Panel>
  );
}
