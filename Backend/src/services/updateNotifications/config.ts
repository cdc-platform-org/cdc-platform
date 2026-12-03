/**
 * @fileoverview URLs and tuning knobs of the update e-mails, read from the environment (nothing hard-coded to a host).
 *
 * Two different hosts are involved, on purpose: the List-Unsubscribe HEADER must point to this API (mail clients
 * POST to it directly, RFC 8058), while the link in the mail BODY points to the frontend /unsubscribe page, which
 * shows a confirmation screen first (link scanners auto-open links, so opening a link must never unsubscribe).
 */
import { BACKEND_URL, EMAIL_UPDATES_API_BASE_URL } from '../../utils/env';

export const FRONTEND_URL = (process.env.FRONTEND_URL || 'https://cdc.org.ge').replace(/\/$/, '');

/** Mail clients require https for List-Unsubscribe; plain http is tolerated only outside production (local testing). */
function apiBaseUrl(): string {
  const base = EMAIL_UPDATES_API_BASE_URL || BACKEND_URL;
  if (base.startsWith('https://')) return base;
  if (process.env.NODE_ENV === 'production') return `https://${base.replace(/^https?:\/\//, '')}`;
  return base;
}

/** Target of the List-Unsubscribe header (and of the browser GET/POST of the frontend page). */
export function unsubscribeApiUrl(token: string): string {
  return `${apiBaseUrl()}/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`;
}

/** Site pages are served under /<locale> except for the default language (Georgian), see next-i18next.config.js. */
export function sitePath(path: string, locale?: string): string {
  return !locale || locale === 'ka' ? path : `/${locale}${path}`;
}

/** The human-facing confirmation page linked from the body of the mail, opened in the reader's language. */
export function unsubscribePageUrl(token: string, locale?: string): string {
  return `${FRONTEND_URL}${sitePath('/unsubscribe', locale)}?token=${encodeURIComponent(token)}`;
}

/** The double opt-in page linked from the "please confirm" mail: it shows a button; only pressing it subscribes. */
export function confirmPageUrl(token: string, locale?: string): string {
  return `${FRONTEND_URL}${sitePath('/confirm-updates', locale)}?token=${encodeURIComponent(token)}`;
}

/** Pause between two update e-mails: Resend's default limit is 2 requests per second, so 600 ms stays below it. */
export function sendIntervalMs(): number {
  const raw = Number(process.env.EMAIL_UPDATES_SEND_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : 600;
}

/** A row is tried this many times in total before it stays FAILED. */
export const MAX_ATTEMPTS = 5;
/** A FAILED row is retried no sooner than this after its last attempt. */
export const RETRY_DELAY_MS = 15 * 60 * 1000;
/** A row stuck in SENDING (worker crashed mid-send) is taken over after this long. */
export const STALE_SENDING_MS = 15 * 60 * 1000;
