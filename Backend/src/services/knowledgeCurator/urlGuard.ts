/**
 * Knowledge curator - which URLs may be touched at all (pure, no I/O).
 * Exports: UrlGuardError, UrlGuardCode, isAllowedHost, parsePublicHttpsUrl, parsePublicHttpsUrlAnyHost, normalizeSourceUrl, domainOf.
 *
 * The curator agent only ever reads official, public pages. A URL is acceptable when it is HTTPS on the
 * default port, carries no credentials, names a host (never a bare IP) and that host is exactly one of the allow-listed
 * host names ("docs.python.org" only when it is listed; never a look-alike such as "python.org.evil.example").
 * The network-level SSRF defence (private / loopback / link-local / metadata addresses, DNS rebinding,
 * redirects) lives in curatorFetch.ts and re-uses this check on EVERY hop; this file is only the cheap,
 * deterministic first line.
 */
import net from 'net';

export type UrlGuardCode = 'INVALID_URL' | 'NOT_HTTPS' | 'CREDENTIALS' | 'BAD_PORT' | 'IP_LITERAL' | 'NOT_ALLOWED';

export class UrlGuardError extends Error {
  constructor(public readonly code: UrlGuardCode, message: string) {
    super(message);
    this.name = 'UrlGuardError';
  }
}

const cleanHost = (hostname: string): string => hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();

/**
 * True when `hostname` is EXACTLY one of the listed host names; false for IP literals. No suffix matching on purpose: a
 * vendor's parent domain can hold user-controlled subdomains (customer sites, project pages), so "any subdomain of
 * mozilla.org" is not "official". Every host the curator may read is named in the registry.
 */
export function isAllowedHost(hostname: string, allowedHosts: readonly string[]): boolean {
  const host = cleanHost(hostname);
  if (!host || net.isIP(host)) return false;
  return allowedHosts.some((allowed) => allowed.toLowerCase() === host);
}

/** Parses `raw` and applies every static rule; throws UrlGuardError with the reason. */
export function parsePublicHttpsUrl(raw: string, allowedDomains: readonly string[]): URL {
  const url = parseHttpsShape(raw);
  const host = cleanHost(url.hostname);
  if (!isAllowedHost(host, allowedDomains)) throw new UrlGuardError('NOT_ALLOWED', `The host ${host} is not on the list of official sources.`);
  return url;
}

/**
 * The same static rules WITHOUT the allow-list, for the RAG hygiene's "is this admin link still alive?" check of links that are
 * not official sources (knowledgeCurator/hygiene.ts). Only curatorFetch's `status` mode may use it: the page text of such a host is
 * never read. The public-address check still runs on every hop inside the connection (curatorFetch.ts).
 */
export function parsePublicHttpsUrlAnyHost(raw: string): URL {
  return parseHttpsShape(raw);
}

function parseHttpsShape(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UrlGuardError('INVALID_URL', 'Not a valid URL.');
  }
  if (url.protocol !== 'https:') throw new UrlGuardError('NOT_HTTPS', 'Only https links are accepted.');
  if (url.username || url.password) throw new UrlGuardError('CREDENTIALS', 'Links with credentials are not accepted.');
  if (url.port && url.port !== '443') throw new UrlGuardError('BAD_PORT', 'Only the default https port is accepted.');
  const host = cleanHost(url.hostname);
  if (net.isIP(host)) throw new UrlGuardError('IP_LITERAL', 'A bare IP address is not accepted.');
  return url;
}

/** Same page, same key: https, lower-case host, no fragment, no tracking parameters, no trailing slash. */
export function normalizeSourceUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/i.test(key)) url.searchParams.delete(key);
    url.hostname = cleanHost(url.hostname);
    return url.href.replace(/\/$/, '');
  } catch {
    return raw.trim().toLowerCase();
  }
}

/** The host of a URL without "www." ("figma.com"), or null. */
export function domainOf(raw: string): string | null {
  try {
    return cleanHost(new URL(raw).hostname).replace(/^www\./, '');
  } catch {
    return null;
  }
}
