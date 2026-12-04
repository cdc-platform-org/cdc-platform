/**
 * Where the extension may sign in and send questions. The CDC website page /office-tutor/connect
 * (Frontend/pages/office-tutor/connect.tsx) hands over an extension-only token; it is accepted only
 * together with an API address from this list, so a page cannot redirect the token elsewhere.
 */
export const CDC_SITE = 'https://www.cdc.org.ge';
export const CONNECT_URL = `${CDC_SITE}/office-tutor/connect`;
/** Production API (Azure App Service), without the trailing /api — chat/client.ts appends the path. */
export const PROD_API = 'https://cdc-api-prod-ffd3e9cma2a4a3f9.westeurope-01.azurewebsites.net';
// Local development only: the production build removes this page from manifest.json (scripts/build.mjs),
// so the connect script never runs there outside an OT_DEV=1 build.
const DEV_SITE_ORIGINS = ['http://localhost:3000'];
const DEV_API = 'http://localhost:4000';

/** Pages the connect content script may run on (also listed in manifest.json). */
export const CONNECT_PAGE_ORIGINS = ['https://www.cdc.org.ge', 'https://cdc.org.ge', ...DEV_SITE_ORIGINS];

export function isConnectPage(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return CONNECT_PAGE_ORIGINS.includes(u.origin) && u.pathname.replace(/\/+$/, '') === '/office-tutor/connect';
  } catch {
    return false;
  }
}

/**
 * The website sends its API_BASE_URL (".../api"); returns the allowed base without "/api", or null.
 * Production pages may only name the production API; the local dev site only the local dev API.
 */
export function allowedApiBase(apiBaseUrl: unknown, pageOrigin: string): string | null {
  if (typeof apiBaseUrl !== 'string') return null;
  const base = apiBaseUrl.trim().replace(/\/+$/, '').replace(/\/api$/, '');
  if (base === PROD_API && pageOrigin.startsWith('https://')) return base;
  if (base === DEV_API && DEV_SITE_ORIGINS.includes(pageOrigin)) return base;
  return null;
}

export const isDeviceToken = (t: unknown): t is string => typeof t === 'string' && /^ot_[A-Za-z0-9_-]{20,80}$/.test(t);

/** Source links under answers: only Microsoft Learn pages are rendered as links. */
export const isSafeSourceUrl = (url: unknown): url is string => typeof url === 'string' && /^https:\/\/learn\.microsoft\.com\//.test(url);
