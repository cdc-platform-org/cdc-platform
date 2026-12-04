// Which hostnames serve a standalone product app instead of the CDC homepage. Used by middleware.ts (routing) and
// by the standalone shell (links back to the main site). Today there is one app, Photo to CNC DXF, served at
// dxf.cdc.org.ge; more domains (e.g. a future .com) come from NEXT_PUBLIC_CNC_DXF_HOSTS, comma separated.
// Pure functions (no Next imports) so node --test can run them and the Edge middleware can import them.

export const DEFAULT_CNC_DXF_HOSTS = ['dxf.cdc.org.ge'];

/** The main CDC site, for the app switcher and "back to CDC" links. */
export const CDC_MAIN_ORIGIN = 'https://www.cdc.org.ge';

/** Query switch for local testing on any host: ?standalone=dxf turns it on (remembered in a cookie), ?standalone=off clears it. */
export const STANDALONE_QUERY = 'standalone';
export const STANDALONE_COOKIE = 'cdc_standalone';

/** "dxf.cdc.org.ge, cleandxf.com" -> ['dxf.cdc.org.ge', 'cleandxf.com']; an unset or empty value gives the default. */
export function parseHosts(value: string | undefined): string[] {
  const hosts = (value ?? '')
    .split(',')
    .map((h) => normalizeHost(h))
    .filter(Boolean);
  return hosts.length ? hosts : DEFAULT_CNC_DXF_HOSTS;
}

/** Lowercase, no port, no scheme, no trailing dot: "DXF.cdc.org.ge:443" -> "dxf.cdc.org.ge". */
export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/\.$/, '');
}

/**
 * True when the request host is a standalone CNC DXF host. dxf.localhost (and www. of any listed host) also count,
 * so the app can be tried locally without editing /etc/hosts (browsers resolve *.localhost to 127.0.0.1).
 */
export function isCncDxfHost(host: string | null | undefined, hosts: string[]): boolean {
  if (!host) return false;
  const h = normalizeHost(host);
  if (h === 'dxf.localhost') return true;
  return hosts.some((allowed) => h === allowed || h === `www.${allowed}`);
}

/** Build-time list (NEXT_PUBLIC_* is inlined by Next, in the browser and in the Edge middleware alike). */
export function configuredCncDxfHosts(): string[] {
  return parseHosts(process.env.NEXT_PUBLIC_CNC_DXF_HOSTS);
}

/** Canonical public URL of the standalone app (first configured host), for SEO tags. */
export function cncDxfCanonicalOrigin(): string {
  return `https://${configuredCncDxfHosts()[0]}`;
}
