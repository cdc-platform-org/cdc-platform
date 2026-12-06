// One sign-in across cdc.org.ge and its sister domains (aia.cdc.org.ge, dxf.cdc.org.ge): opt-in, off by default.
// The login token lives in localStorage / sessionStorage, which is per origin, so a second domain would start signed out.
// With NEXT_PUBLIC_AUTH_COOKIE_DOMAIN=.cdc.org.ge (baked in at build time) a copy of the token is also written to a
// cookie on that parent domain; any CDC domain that finds the cookie but no local session adopts it, and signing out
// anywhere removes the cookie, which signs the other domains out the next time they load (see syncSharedSession).
// Why a NEW cookie name (cdc_sso) and not the existing host-only "token" cookie: two cookies of the same name with
// different Domain attributes would both be sent and read back in an unpredictable order.
// Trade-off the owner accepted by setting the variable: the token is readable by scripts on every *.cdc.org.ge host and
// is sent in the Cookie header to the server behind every *.cdc.org.ge name, and any of those hosts can also WRITE the
// cookie (that would sign every CDC domain into the writer's account). So only domains CDC itself controls may live
// under the parent domain, and the variable may only be set once the whole DNS zone has been checked.
// Never set the variable to a public suffix; it needs at least three labels (cdc.org.ge) and must be a suffix of the
// current host, otherwise the feature stays off on that host (e.g. a Vercel preview URL).
// The cookie name carries the __Secure- prefix: a browser refuses to store such a cookie from a plain-http page, so a
// network attacker cannot plant one through an http response for some *.cdc.org.ge name. Secure is added on https;
// SameSite=Lax is enough because all these domains are the same site (same registrable domain).

const SSO_COOKIE = '__Secure-cdc_sso';
const SSO_MARK = 'cdc_sso_synced';
const REMEMBER_DAYS = 7;
const MALFORMED = '?';

/** The configured parent domain ("cdc.org.ge", leading dot stripped) when it is valid for this host, else null. */
export function sharedCookieDomain(hostname: string | undefined = typeof window === 'undefined' ? undefined : window.location.hostname): string | null {
  const raw = (process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN ?? '').trim().toLowerCase().replace(/^\./, '');
  // Two dots at least ("cdc.org.ge"): a value like "org.ge" is a public suffix, the browser would drop the cookie and every load would look like a sign-out.
  if (!raw || !hostname || raw.split('.').length < 3) return null;
  const host = hostname.toLowerCase();
  return host === raw || host.endsWith(`.${raw}`) ? raw : null;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  for (const part of document.cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        // A cookie that cannot be decoded is garbage, not "no cookie": returning null would read as "signed out elsewhere".
        return MALFORMED;
      }
    }
  }
  return null;
}

function attributes(domain: string, days: number | undefined): string {
  const expires = days !== undefined ? `; expires=${new Date(Date.now() + days * 24 * 60 * 60 * 1000).toUTCString()}` : '';
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  return `; domain=.${domain}; path=/; SameSite=Lax${expires}${secure}`;
}

/** Called after a login / token change: publishes the session on the parent domain. No-op when the feature is off. */
export function publishSharedSession(token: string, remember: boolean): void {
  const domain = sharedCookieDomain();
  if (!domain || typeof document === 'undefined') return;
  document.cookie = `${SSO_COOKIE}=${encodeURIComponent(`${remember ? 'r' : 's'}.${token}`)}${attributes(domain, remember ? REMEMBER_DAYS : undefined)}`;
  markSharedParticipation();
}

/**
 * Marks this domain as a participant of the shared session. publishSharedSession does it for the domain that logged in;
 * a domain that ADOPTED the session must do it too, otherwise a logout on the first domain (cookie removed) would look
 * to the second one like "a session from before the feature existed" and it would publish the old token again.
 */
export function markSharedParticipation(): void {
  if (!sharedCookieDomain() || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SSO_MARK, '1');
  } catch {
    // ignore: without storage this domain simply follows the cookie
  }
}

/** Pure: does the shared cookie hold a valid session of a DIFFERENT token than `token`? (Then a refusal of `token` is not about it.) */
export function cookieHoldsOtherToken(cookieValue: string | null, token: string | null | undefined): boolean {
  const match = cookieValue ? /^([rs])\.(.+)$/.exec(cookieValue) : null;
  return !!token && !!match && match[2] !== token;
}

/**
 * Called on logout / 401: removes the shared cookie (every domain then ends its session when it next loads).
 * `rejectedToken`: set when a server refused that token (not an explicit logout): the cookie then stays if it already holds a newer token.
 */
export function revokeSharedSession(rejectedToken?: string | null): void {
  const domain = sharedCookieDomain();
  if (!domain || typeof document === 'undefined') return;
  if (cookieHoldsOtherToken(readCookie(SSO_COOKIE), rejectedToken)) return;
  document.cookie = `${SSO_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 UTC${attributes(domain, undefined)}`;
  try {
    window.localStorage.removeItem(SSO_MARK);
  } catch {
    // ignore
  }
}

export type SharedSessionAction =
  | { kind: 'none' }
  | { kind: 'adopt'; token: string; remember: boolean }
  | { kind: 'publish' }
  | { kind: 'signOut' };

/**
 * Pure decision (unit-testable): what this domain should do given its own token and the shared cookie.
 *  - cookie present and different from the local token -> adopt it (signed in elsewhere, or another account there);
 *  - cookie absent, but this domain took part before (mark set) and still has a token -> the user signed out elsewhere;
 *  - cookie absent, never took part, has a token (a session from before the feature was switched on) -> publish it;
 *  - otherwise nothing. A cookie that does not look like "r.<token>" / "s.<token>" is ignored.
 */
export function decideSharedSession(cookieValue: string | null, localToken: string | null, participated: boolean): SharedSessionAction {
  const match = cookieValue ? /^([rs])\.(.+)$/.exec(cookieValue) : null;
  if (match) {
    return match[2] === localToken ? { kind: 'none' } : { kind: 'adopt', token: match[2], remember: match[1] === 'r' };
  }
  if (cookieValue || !localToken) return { kind: 'none' };
  return participated ? { kind: 'signOut' } : { kind: 'publish' };
}

/** Reads the cookie and the local mark for decideSharedSession; { kind: 'none' } when the feature is off on this host. */
export function readSharedSession(localToken: string | null): SharedSessionAction {
  if (!sharedCookieDomain() || typeof window === 'undefined') return { kind: 'none' };
  let participated = false;
  try {
    participated = window.localStorage.getItem(SSO_MARK) === '1';
  } catch {
    participated = false;
  }
  return decideSharedSession(readCookie(SSO_COOKIE), localToken, participated);
}
