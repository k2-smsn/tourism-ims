import type { MetadataRoute } from 'next';

// Search engines read the pages that everybody can open. The other ones need the database or a session.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: ['/$', '/trips', '/contact', '/_next/static/'], disallow: ['/', '/trips/*/book'] } };
}
