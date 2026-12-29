import { NextResponse, type NextRequest } from 'next/server';
import { answersWithin } from '@/platform/database';
import { cameThroughFrontDoor, SECRET_HEADER } from '@/platform/front-door';
import { hasSeal } from '@/platform/seal';
import { SESSION_NAMES } from './app/_lib/session-name';

// The front page is static and has its own policy in `next.config.ts`. Private files bring a stricter one.
const ownPolicy = (path: string) => path === '/' || path.startsWith('/files/');
const isPublic = (path: string) => /^\/(trips(\/[^/]+)?|contact|robots\.txt|icon\.svg)?$/.test(path);

const PATIENCE = 2_500;
const LONGEST_WAKE = 50_000;

// Only a session or a link that this app gave out leads to the database. This keeps strangers from waking it.
async function asksDatabase({ method, cookies, nextUrl }: NextRequest): Promise<boolean> {
  if (method !== 'GET' || isPublic(nextUrl.pathname)) return false;
  const codes = [...Object.values(SESSION_NAMES).map((name) => cookies.get(name)?.value), nextUrl.searchParams.get('link')];
  return (await Promise.all(codes.map(hasSeal))).includes(true);
}

// Only scripts that carry the one-time code of this response may run.
function policyWith(nonce: string): string {
  const developing = process.env.NODE_ENV === 'development';
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${developing ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${developing ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export async function proxy(request: NextRequest) {
  if (!(await cameThroughFrontDoor(request.headers.get(SECRET_HEADER)))) {
    return new NextResponse('Please use the address of the website.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const path = request.nextUrl.pathname;
  // The waiting page asks here, and gets the answer when the database is awake. Nobody else needs it, and a request that
  // waits would take the place of a visitor.
  if (path === '/ready') {
    const status = !(await asksDatabase(request)) ? 404 : (await answersWithin(LONGEST_WAKE)) ? 204 : 503;
    return new NextResponse(null, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  const asleep = (await asksDatabase(request)) && !(await answersWithin(PATIENCE));
  if (ownPolicy(path) && !asleep) return NextResponse.next();

  const policy = policyWith(Buffer.from(crypto.randomUUID()).toString('base64'));
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = asleep
    ? NextResponse.rewrite(new URL('/waking', request.url), { status: 503, request: { headers } })
    : // The waiting page only stands in for another one.
      path === '/waking'
      ? NextResponse.rewrite(new URL('/nothing-here', request.url), { request: { headers } })
      : NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  if (asleep) response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const config = { matcher: ['/((?!_next/static/).*)'] };
