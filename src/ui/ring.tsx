export type RingPart = 'done' | 'open' | 'late';

const colours: Record<RingPart, string> = { done: 'stroke-accent', open: 'stroke-track', late: 'stroke-bad' };

// The readiness ring. Each part is one check, and the ring is closed when the trip can leave. The label says the same
// in words, because colour is never the only sign.
export function Ring({ parts, label, size = 'normal' }: { parts: RingPart[]; label: string; size?: 'small' | 'normal' | 'large' | 'huge' }) {
  const radius = 42;
  const closed = parts.every((part) => part === 'done');
  const gap = closed || parts.length < 2 ? 0 : 5.5;
  const share = 100 / parts.length;
  const done = parts.filter((part) => part === 'done').length;
  const sizes = { small: 'size-12', normal: 'size-24', large: 'size-44', huge: '-m-1.5 size-52 lg:-m-2 lg:size-80' };
  return (
    <svg viewBox="0 0 100 100" role="img" aria-label={label} className={sizes[size]}>
      {parts.map((part, index) => (
        <circle
          key={index}
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="11"
          strokeLinecap={closed ? 'butt' : 'round'}
          pathLength="100"
          strokeDasharray={`${share - gap + (closed ? 0.3 : 0)} 100`}
          transform={`rotate(${index * (360 / parts.length) - 90 + (gap / 2) * 3.6} 50 50)`}
          className={`${colours[part]} ${part === 'done' ? 'animate-ring' : ''}`}
        />
      ))}
      {size !== 'small' && (
        <text x="50" y="51" textAnchor="middle" dominantBaseline="middle" className="fill-ink text-[22px] font-bold tracking-tight">
          {done}/{parts.length}
        </text>
      )}
    </svg>
  );
}
