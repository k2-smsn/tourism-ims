import type { ReactNode } from 'react';

// Numbers in columns. On a small screen the table scrolls inside its panel, so the page stays in place.
export function Table({ label, head, children, foot }: { label: string; head: string[]; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-collapse text-right tabular-nums [&_td]:px-5 [&_td]:py-3 [&_th]:px-5 [&_th]:py-3 [&_th:first-child]:text-left">
        <thead>
          <tr className="border-b border-line text-[0.9375rem] text-soft">
            {head.map((name) => (
              <th key={name} scope="col" className="whitespace-nowrap font-medium">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
        {foot && <tfoot className="border-t border-line font-semibold">{foot}</tfoot>}
      </table>
    </div>
  );
}

// A bar next to a number that is written out, so the length only helps to compare. It is drawn as a picture, because the
// pages allow no styles inside an element.
export function Bar({ share }: { share: number }) {
  return (
    <svg aria-hidden className="block h-2.5 w-full rounded-r bg-sunken">
      <rect width={`${Math.round(Math.min(1, Math.max(0, share)) * 1000) / 10}%`} height="100%" rx="3" className="fill-accent" />
    </svg>
  );
}
