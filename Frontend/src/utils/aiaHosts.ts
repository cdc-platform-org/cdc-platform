// Which hostnames serve the standalone Aia (AI teacher) site instead of the CDC homepage, and where Aia links point.
// NEXT_PUBLIC_AIA_HOSTS is a comma separated list ("aia.cdc.org.ge,aia.localhost:3000"); EMPTY (the default) means
// "no Aia domain": cdc.org.ge then behaves exactly as before and the homepage links to the in-site Aia pages instead.
// Used by middleware.ts (routing), pages/aia (SEO) and the CDC homepage (link to the Aia host).
// Pure functions (no Next imports) so node --test can run them and the Edge middleware can import them.
// The Backend mirrors the list in AIA_HOSTS (config/corsOrigins.ts): CORS and the OAuth / payment return allow-list.

// Same rule as standaloneHosts.normalizeHost (copied, not imported, so `node --test` can load this file without an extension).
const normalizeHost = (host: string): string => host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/\.$/, '');

/** "aia.cdc.org.ge, aia.localhost:3000" -> ['aia.cdc.org.ge', 'aia.localhost'] (no ports, no schemes, empty entries dropped). */
export function parseAiaHosts(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((h) => normalizeHost(h))
    .filter(Boolean);
}

/** Build-time list (NEXT_PUBLIC_* is inlined by Next, in the browser and in the Edge middleware alike). */
export function configuredAiaHosts(): string[] {
  return parseAiaHosts(process.env.NEXT_PUBLIC_AIA_HOSTS);
}

/** True when the request host is exactly one of the configured Aia hosts (www. of a listed host counts too). */
export function isAiaHost(host: string | null | undefined, hosts: string[]): boolean {
  if (!host || hosts.length === 0) return false;
  const h = normalizeHost(host);
  return hosts.some((allowed) => h === allowed || h === `www.${allowed}`);
}

/** The Aia site's public origin (first configured host), or null when no Aia domain is configured. */
export function aiaCanonicalOrigin(hosts: string[] = configuredAiaHosts()): string | null {
  const first = hosts.find((h) => !h.endsWith('.localhost')) ?? hosts[0];
  if (!first) return null;
  return first.endsWith('.localhost') ? `http://${first}:3000` : `https://${first}`;
}

/** Link to Aia from other CDC pages: the Aia domain when configured, else the in-site route (`fallbackPath`). */
export function aiaLink(fallbackPath: string, hosts: string[] = configuredAiaHosts()): string {
  const origin = aiaCanonicalOrigin(hosts);
  // Only a real public domain is linked from the main site; aia.localhost is a local-testing alias, never a target.
  return origin && origin.startsWith('https://') ? origin : fallbackPath;
}
