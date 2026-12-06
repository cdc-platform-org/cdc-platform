// Hostname routing for standalone apps (helpers: src/utils/standaloneHosts.ts for CNC DXF, src/utils/aiaHosts.ts for Aia).
// On a CNC DXF host (dxf.cdc.org.ge, NEXT_PUBLIC_CNC_DXF_HOSTS, dxf.localhost) the home page "/" is rewritten to
// /dxf, the Photo to CNC DXF landing + studio; the browser keeps showing "/". On an Aia host
// (NEXT_PUBLIC_AIA_HOSTS, e.g. aia.cdc.org.ge) "/" is rewritten to /aia, and robots.txt / sitemap.xml to the Aia-only
// versions (so the two domains are not duplicate content). Everything else (/auth/*, /login, /register, /payments/*,
// /api/*, /verify/*, static files) is untouched, so sign-in, payments and certificate checks work on the same domain.
// An empty NEXT_PUBLIC_AIA_HOSTS (the default) switches the Aia routing off: cdc.org.ge behaves exactly as before.
// ?standalone=dxf|aia does the same on any host for local testing (next dev only, never in a production build, so a link
// cannot switch someone's www.cdc.org.ge homepage) and is remembered in a session cookie; ?standalone=off clears it.
import { NextResponse, type NextRequest } from 'next/server';
import { STANDALONE_COOKIE, STANDALONE_QUERY, configuredCncDxfHosts, isCncDxfHost } from './src/utils/standaloneHosts';
import { configuredAiaHosts, isAiaHost } from './src/utils/aiaHosts';

const HOSTS = configuredCncDxfHosts();
const AIA_HOSTS = configuredAiaHosts();
const QUERY_SWITCH = process.env.NODE_ENV !== 'production';

export function middleware(request: NextRequest) {
  const url = request.nextUrl;
  const flag = QUERY_SWITCH ? url.searchParams.get(STANDALONE_QUERY) : null;
  // The Host header only (x-forwarded-host is client-controlled on some proxies); Vercel sets Host to the served domain.
  const host = request.headers.get('host');
  const testCookie = QUERY_SWITCH ? request.cookies.get(STANDALONE_COOKIE)?.value : undefined;
  const standalone = flag === 'dxf' || (flag !== 'off' && flag !== 'aia' && (isCncDxfHost(host, HOSTS) || testCookie === 'dxf'));
  const aia = flag === 'aia' || (flag !== 'off' && flag !== 'dxf' && (isAiaHost(host, AIA_HOSTS) || testCookie === 'aia'));

  let response: NextResponse;
  if (standalone && url.pathname === '/') {
    const target = url.clone();
    target.pathname = '/dxf';
    response = NextResponse.rewrite(target);
  } else if (standalone && url.pathname === '/dashboard/tools/cnc-dxf') {
    // The in-platform tool page lives on "/" here: one address per app on its own domain.
    const target = url.clone();
    target.pathname = '/';
    response = NextResponse.redirect(target);
  } else if (aia && (url.pathname === '/' || url.pathname === '/robots.txt' || url.pathname === '/sitemap.xml')) {
    // "/" is the Aia landing / workspace; the crawler files list only that page (pages/aia/*). The query string is kept.
    const target = url.clone();
    target.pathname = url.pathname === '/' ? '/aia' : url.pathname === '/robots.txt' ? '/aia/robots.txt' : '/aia/sitemap.xml';
    response = NextResponse.rewrite(target);
  } else {
    response = NextResponse.next();
  }

  if (flag === 'dxf' || flag === 'aia') response.cookies.set(STANDALONE_COOKIE, flag, { path: '/', sameSite: 'lax' });
  if (flag === 'off') response.cookies.delete(STANDALONE_COOKIE);
  return response;
}

// Only the paths above: the middleware never runs for assets, API routes or the rest of the site.
// With i18n on, Next matches these under every locale prefix too (/en, /de/dashboard/tools/cnc-dxf, ...).
export const config = { matcher: ['/', '/dashboard/tools/cnc-dxf', '/robots.txt', '/sitemap.xml'] };
