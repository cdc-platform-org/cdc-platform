/**
 * Google Calendar mirror of scheduled social posts: one event per approved
 * post (title, platform, admin link), updated on reschedule and removed on
 * unapprove/reject/delete.
 * Exports: calendarServiceAccountEmail, isSocialCalendarConfigured, upsertPostEvent,
 * deletePostEvent, CalendarAccessError, CalendarPost.
 *
 * Auth: GOOGLE_SERVICE_ACCOUNT_JSON (service account; the calendar
 * GOOGLE_CALENDAR_ID must be SHARED with the service-account email with
 * "Make changes to events"). Falls back to GOOGLE_CALENDAR_CLIENT_EMAIL /
 * GOOGLE_CALENDAR_PRIVATE_KEY. Calendar trouble never blocks publishing.
 */
import { JWT } from 'google-auth-library';

const API = 'https://www.googleapis.com/calendar/v3';

export class CalendarAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CalendarAccessError';
  }
}

function credentials(): { email: string; key: string } | null {
  const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (raw) {
    try {
      const j = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as { client_email?: string; private_key?: string };
      if (j.client_email && j.private_key) return { email: j.client_email, key: j.private_key.replace(/\\n/g, '\n') };
    } catch {
      /* fall through to the older pair */
    }
  }
  const email = (process.env.GOOGLE_CALENDAR_CLIENT_EMAIL || '').trim();
  const key = (process.env.GOOGLE_CALENDAR_PRIVATE_KEY || '').trim().replace(/\\n/g, '\n');
  return email && key ? { email, key } : null;
}

const calendarId = () => (process.env.GOOGLE_CALENDAR_ID || '').trim();

/** The email the calendar must be shared with (shown in admin; never the key). */
export function calendarServiceAccountEmail(): string | null {
  return credentials()?.email ?? null;
}

export function isSocialCalendarConfigured(): boolean {
  return !!(credentials() && calendarId());
}

let client: JWT | null = null;
async function token(): Promise<string> {
  const c = credentials();
  if (!c) throw new CalendarAccessError('Google Calendar is not configured (GOOGLE_SERVICE_ACCOUNT_JSON).');
  if (!client) client = new JWT({ email: c.email, key: c.key, scopes: ['https://www.googleapis.com/auth/calendar.events'] });
  const t = await client.getAccessToken();
  if (!t.token) throw new CalendarAccessError('Could not get a Google Calendar token.');
  return t.token;
}

export interface CalendarPost {
  platform: string;
  scheduledAt: Date;
  productTitle: string;
  adminUrl: string;
  caption: string;
  calendarEventId: string | null;
}

function accessMessage(status: number): string {
  const email = calendarServiceAccountEmail();
  return `Google Calendar refused access (HTTP ${status}). Share the calendar ${calendarId()} with ${email ?? 'the service account'} and give it "Make changes to events".`;
}

/** Creates or updates the event; returns its id. */
export async function upsertPostEvent(post: CalendarPost, fetchImpl: typeof fetch = fetch, getToken: () => Promise<string> = token): Promise<string> {
  const body = {
    summary: `[${post.platform}] ${post.productTitle}`.slice(0, 200),
    description: `${post.caption.slice(0, 900)}\n\nAdmin: ${post.adminUrl}`,
    start: { dateTime: post.scheduledAt.toISOString() },
    end: { dateTime: new Date(post.scheduledAt.getTime() + 15 * 60_000).toISOString() },
  };
  const base = `${API}/calendars/${encodeURIComponent(calendarId())}/events`;
  const url = post.calendarEventId ? `${base}/${encodeURIComponent(post.calendarEventId)}` : base;
  const res = await fetchImpl(url, { method: post.calendarEventId ? 'PATCH' : 'POST', headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (res.status === 404 && post.calendarEventId) return upsertPostEvent({ ...post, calendarEventId: null }, fetchImpl, getToken); // deleted in Calendar: recreate
  if (res.status === 403 || res.status === 404) throw new CalendarAccessError(accessMessage(res.status));
  if (!res.ok) throw new Error(`Google Calendar HTTP ${res.status}`);
  return ((await res.json()) as { id: string }).id;
}

export async function deletePostEvent(eventId: string, fetchImpl: typeof fetch = fetch, getToken: () => Promise<string> = token): Promise<void> {
  const res = await fetchImpl(`${API}/calendars/${encodeURIComponent(calendarId())}/events/${encodeURIComponent(eventId)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${await getToken()}` } });
  if (res.status === 403) throw new CalendarAccessError(accessMessage(403));
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`Google Calendar HTTP ${res.status}`);
}
