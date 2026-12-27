// The picture of a trip: the ring of Islaya as the sun, over a place drawn in a few shapes.
const scenes = {
  beach: { sky: '#ffd9a0', far: '#f3a683', near: '#2a9d8f', front: '#f6e7c1', land: 'M0 118 C60 96 110 100 160 116 S270 132 320 112 V200 H0Z', shore: 'M0 158 C70 140 150 176 320 146 V200 H0Z' },
  sea: { sky: '#bfe3f5', far: '#6fb7d6', near: '#1d6f98', front: '#0f4c75', land: 'M0 112 C50 104 90 120 160 112 S260 104 320 112 V200 H0Z', shore: 'M0 152 C60 140 120 164 180 152 S280 140 320 152 V200 H0Z' },
  mountain: { sky: '#f7d6c4', far: '#9c89b8', near: '#4f7c5b', front: '#2f5d46', land: 'M0 140 L70 66 L118 112 L176 48 L250 122 L286 94 L320 128 V200 H0Z', shore: 'M0 166 C80 130 170 176 320 140 V200 H0Z' },
  city: { sky: '#dcd3f0', far: '#8d99c4', near: '#4c5b8f', front: '#2c365e', land: 'M0 200 V120 H28 V88 H58 V128 H84 V70 H112 V110 H146 V54 H172 V104 H206 V82 H236 V126 H266 V96 H296 V118 H320 V200Z', shore: 'M0 200 V160 H50 V146 H96 V166 H150 V150 H214 V170 H262 V152 H320 V200Z' },
} as const;

export type SceneName = keyof typeof scenes;

export function Scene({ name, className }: { name: SceneName; className?: string }) {
  const { sky, far, near, front, land, shore } = scenes[name];
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden className={className}>
      <rect width="320" height="200" fill={sky} />
      <circle cx="222" cy="78" r="33" fill="none" stroke="#ffb703" strokeWidth="15" />
      <path d={land} fill={far} />
      <path d={shore} fill={near} />
      <path d="M0 184 C80 172 200 192 320 178 V200 H0Z" fill={front} />
    </svg>
  );
}
