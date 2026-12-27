// The ring as a sun above an island.
export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <circle cx="16" cy="14" r="9.5" fill="none" stroke="#ffb703" strokeWidth="4.5" />
      <path d="M2 27c4.5 0 5.5-6.5 14-6.5S25.5 27 30 27z" fill="currentColor" />
    </svg>
  );
}
