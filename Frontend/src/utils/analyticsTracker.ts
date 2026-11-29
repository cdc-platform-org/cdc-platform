// Client side of the self-hosted site analytics (backend: POST /api/track).
// Privacy: without the visitor's analytics consent (cookie banner, key
// `cdc-cookie-consent`) only an anonymous count is sent — no visitor/session
// id, and the server drops the login too. Paths are sent without query or
// hash. Never throws and never blocks the page. Mounted by
// components/analytics/SiteTracker.tsx.
import { API_BASE_URL } from '../services/apiClient';
import { getAuthToken } from './authStorage';

const CONSENT_KEY = 'cdc-cookie-consent';
const VISITOR_KEY = 'cdc-analytics-visitor';
const SESSION_KEY = 'cdc-analytics-session';

interface TrackEvent { type: 'page_view' | 'click'; path: string; target?: string }

const queue: TrackEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function hasConsent(): boolean {
  try {
    return JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null')?.analytics === true;
  } catch {
    return false;
  }
}

function randomId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
}

function storedId(storage: Storage, key: string): string {
  let id = storage.getItem(key);
  if (!id) { id = randomId(); storage.setItem(key, id); }
  return id;
}

function flush() {
  timer = null;
  if (queue.length === 0) return;
  const events = queue.splice(0, 20);
  try {
    const consent = hasConsent();
    const token = getAuthToken();
    void fetch(`${API_BASE_URL}/track`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(consent && token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({
        consent,
        ...(consent ? { visitorId: storedId(localStorage, VISITOR_KEY), sessionId: storedId(sessionStorage, SESSION_KEY) } : {}),
        referrer: document.referrer || undefined,
        locale: document.documentElement.lang || undefined,
        events,
      }),
    }).catch(() => undefined);
  } catch {
    // Analytics must never affect the page.
  }
  if (queue.length > 0) schedule();
}

function schedule() {
  if (!timer) timer = setTimeout(flush, 1500);
}

// Paths that must never reach the analytics table: the admin panel, and the NFC business cards (/c/<secretToken>, optionally
// with a locale prefix) whose URL is a secret.
function isPrivatePath(path: string): boolean {
  return path.startsWith('/admin') || /^\/(?:[a-z]{2}\/)?c\//.test(path);
}

export function trackPageView(path: string) {
  if (isPrivatePath(path)) return;
  queue.push({ type: 'page_view', path });
  schedule();
}

/** Delegated click handler: internal links and anything marked data-track="label". */
export function handleClick(event: MouseEvent) {
  const el = (event.target as Element | null)?.closest?.('a[href], [data-track]') as HTMLElement | null;
  if (!el || isPrivatePath(location.pathname)) return;
  const label = el.getAttribute('data-track');
  let target: string | undefined;
  if (label) {
    target = label;
  } else {
    try {
      const url = new URL((el as HTMLAnchorElement).href, location.href);
      target = url.origin === location.origin ? url.pathname : url.hostname;
    } catch {
      return;
    }
  }
  queue.push({ type: 'click', path: location.pathname, target });
  schedule();
}

export function flushOnHide() {
  if (document.visibilityState === 'hidden') flush();
}
