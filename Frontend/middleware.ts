// Hostname routing for standalone product apps (helpers: src/utils/standaloneHosts.ts).
// On a CNC DXF host (dxf.cdc.org.ge, NEXT_PUBLIC_CNC_DXF_HOSTS, dxf.localhost) the home page "/" is rewritten to
// /dxf, the Photo to CNC DXF landing + studio; the browser keeps showing "/". Everything else (/auth/*, /login,
// /register, /payments/*, /api/*, static files) is untouched, so sign-in and payment pages work on the same domain.
// ?standalone=dxf does the same on any host for local testing (next dev only, never in a production build, so a link
// cannot switch someone's www.cdc.org.ge homepage) and is remembered in a session cookie; ?standalone=off clears it.
import { NextResponse, type NextRequest } from 'next/server';
import { STANDALONE_COOKIE, STANDALONE_QUERY, configuredCncDxfHosts, isCncDxfHost } from './src/utils/standaloneHosts';

const HOSTS = configuredCncDxfHosts();
const QUERY_SWITCH = process.env.NODE_ENV !== 'production';

export function middleware(request: NextRequest) {
  const url = request.nextUrl;
  const flag = QUERY_SWITCH ? url.searchParams.get(STANDALONE_QUERY) : null;
  // The Host header only (x-forwarded-host is client-controlled on some proxies); Vercel sets Host to the served domain.
  const host = request.headers.get('host');
  const testCookie = QUERY_SWITCH && request.cookies.get(STANDALONE_COOKIE)?.value === 'dxf';
  const standalone = flag === 'dxf' || (flag !== 'off' && (isCncDxfHost(host, HOSTS) || testCookie));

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
  } else {
    response = NextResponse.next();
  }

  if (flag === 'dxf') response.cookies.set(STANDALONE_COOKIE, 'dxf', { path: '/', sameSite: 'lax' });
  if (flag === 'off') response.cookies.delete(STANDALONE_COOKIE);
  return response;
}

// Only the two paths above: the middleware never runs for assets, API routes or the rest of the site.
// With i18n on, Next matches these under every locale prefix too (/en, /de/dashboard/tools/cnc-dxf, ...).
export const config = { matcher: ['/', '/dashboard/tools/cnc-dxf'] };
