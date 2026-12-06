// Browser origins allowed to call the API (CORS), used by server.ts. The history of why apex + www are always on
// the list is in server.ts. Standalone product apps on their own domains (Photo to CNC DXF on dxf.cdc.org.ge, see
// Frontend middleware.ts) are added from CNC_DXF_HOSTS (comma-separated hostnames, default dxf.cdc.org.ge); keep it
// in step with the frontend's NEXT_PUBLIC_CNC_DXF_HOSTS. The AI teacher Aia has its own domain too (aia.cdc.org.ge):
// AIA_HOSTS (comma-separated hostnames), mirrored by the frontend's NEXT_PUBLIC_AIA_HOSTS. Unlike the DXF app it is
// OPT-IN: unset or empty trusts no Aia domain at all, because this list is also the allow-list of where an OAuth
// sign-in or a payment sends the browser back to, so a host must be trusted on purpose (and can be switched off again
// by clearing the variable). Auth is a Bearer header, not a cookie, so no credentials mode.

export const DEFAULT_CNC_DXF_HOSTS = ['dxf.cdc.org.ge'];

function hostnames(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/\.$/, ''))
    .filter(Boolean);
}

function originsFromHosts(value: string | undefined, fallback: string[]): string[] {
  const hosts = hostnames(value);
  return (hosts.length ? hosts : fallback).map((h) => `https://${h}`);
}

/** "aia.cdc.org.ge" -> ['https://aia.cdc.org.ge'] (https only; an unset or empty value trusts no Aia domain: opt-in). */
export function aiaAppOrigins(value: string | undefined): string[] {
  return hostnames(value).map((h) => `https://${h}`);
}

/** "dxf.cdc.org.ge, https://CleanDXF.com" -> ['https://dxf.cdc.org.ge', 'https://cleandxf.com'] (https only). */
export function standaloneAppOrigins(value: string | undefined): string[] {
  return originsFromHosts(value, DEFAULT_CNC_DXF_HOSTS);
}

export function buildAllowedOriginPatterns(env: NodeJS.ProcessEnv = process.env): string[] {
  const list = [
    env.FRONTEND_URL || 'https://cdc.org.ge',
    'https://cdc.org.ge',
    'https://www.cdc.org.ge',
    ...standaloneAppOrigins(env.CNC_DXF_HOSTS),
    ...aiaAppOrigins(env.AIA_HOSTS),
    ...(env.ADDITIONAL_CORS_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean) ?? []),
    // Local: the main site and the standalone apps' dxf.localhost / aia.localhost (browsers resolve *.localhost to 127.0.0.1).
    ...(env.NODE_ENV !== 'production' ? ['http://localhost:3000', 'http://dxf.localhost:3000', 'http://aia.localhost:3000'] : []),
  ];
  return [...new Set(list)];
}

// A pattern is either an exact origin ("https://staging.cdc.org.ge") or a
// `*.` wildcard ("*.vercel.app") matching any https subdomain of the rest —
// deliberately https-only and requires at least one label before the
// suffix, so `*.vercel.app` matches `https://cdc-platform-git-foo.vercel.app`
// but not `http://vercel.app` or `https://vercel.app` itself.
export function originMatches(origin: string, pattern: string): boolean {
  if (!pattern.startsWith('*.')) return origin === pattern;
  const suffix = pattern.slice(1); // ".vercel.app"
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === 'https:' && hostname.endsWith(suffix) && hostname.length > suffix.length;
  } catch {
    return false;
  }
}

/**
 * Where a browser goes back to after an OAuth sign-in or a payment that started on a standalone app domain
 * (dxf.cdc.org.ge, aia.cdc.org.ge). Only an exact standalone app origin is honoured (plus the local dxf.localhost /
 * aia.localhost outside production); anything else, including a missing or forged value, is null / the main site
 * (FRONTEND_URL), so this can never become an open redirect.
 */
export function standaloneReturnOrigin(candidate: unknown, env: NodeJS.ProcessEnv = process.env): string | null {
  if (typeof candidate !== 'string' || !candidate) return null;
  const allowed = [
    ...standaloneAppOrigins(env.CNC_DXF_HOSTS),
    ...aiaAppOrigins(env.AIA_HOSTS),
    ...(env.NODE_ENV !== 'production' ? ['http://dxf.localhost:3000', 'http://aia.localhost:3000'] : []),
  ];
  const origin = candidate.trim().replace(/\/+$/, '').toLowerCase();
  return allowed.includes(origin) ? origin : null;
}

export function pickReturnOrigin(candidate: unknown, env: NodeJS.ProcessEnv = process.env): string {
  return standaloneReturnOrigin(candidate, env) ?? (env.FRONTEND_URL || 'https://cdc.org.ge');
}
