import type { NextConfig } from 'next';

const developing = process.env.NODE_ENV === 'development';

const everyPage = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

// The front page is built once and is the same for everybody, so it cannot carry a one-time script code. It shows no
// personal data and takes no input. All other pages get their stricter policy from `src/proxy.ts`.
const frontPagePolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${developing ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  output: 'standalone',
  outputFileTracingExcludes: { '/*': ['.git/**', '.local/**', 'infra/**', 'tests/**', 'src/**'] },
  poweredByHeader: false,
  // No page shows a photo from outside, so the address that resizes images stays closed.
  images: { unoptimized: true },
  agentRules: false,
  // A photo of a payment or a document can have 4 MB, and the form around it needs a little more.
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: '4.5mb' } },
  headers: async () => [
    { source: '/:path*', headers: everyPage },
    { source: '/', headers: [{ key: 'Content-Security-Policy', value: frontPagePolicy }] },
  ],
};

export default config;
