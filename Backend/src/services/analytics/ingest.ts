// Ingest side of self-hosted site analytics: turns a tracker batch into
// AnalyticsEvent rows. Reporting lives in ./report.ts, the 180-day purge in
// ./retention.ts. Privacy rules enforced HERE (not trusted from the client):
//  - no IP / raw User-Agent is stored; `dailyVisitor` is an HMAC(day|ip|ua)
//    that only de-duplicates visitors within one UTC day;
//  - visitorId / sessionId / userId are kept only when the caller says the
//    visitor consented to analytics cookies;
//  - paths lose their query string and hash; the referrer keeps its host only.
import { createHmac } from 'crypto';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import type { TrackBatch } from '../../schemas/analyticsSchemas';

const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|axios|node-fetch|preview/i;
const COURSE_PATH = /^\/courses\/([A-Za-z0-9-]{8,64})(?:\/|$)/;
// Admin and API traffic is the owner's own browsing, not visitors. NFC business cards (/c/<secretToken>, with an optional
// locale prefix) are never recorded: the URL itself is a secret and must not be stored in the analytics table.
const IGNORED_PATH = /^\/(admin|api|_next)(\/|$)|^\/(?:[a-z]{2}\/)?c\//;

const ANALYTICS_SECRET = process.env.ANALYTICS_SECRET || JWT_SECRET;

export function isBotUserAgent(ua: string | undefined): boolean {
  return !ua || BOT_UA.test(ua);
}

export function deviceFromUserAgent(ua: string): 'mobile' | 'tablet' | 'desktop' {
  if (/ipad|tablet/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet';
  if (/mobi|iphone|android/i.test(ua)) return 'mobile';
  return 'desktop';
}

/** Pathname only (no query/hash), always starting with "/", capped in length. */
export function cleanPath(raw: string): string | null {
  let value = raw.trim();
  try {
    if (/^https?:\/\//i.test(value)) value = new URL(value).pathname;
  } catch {
    return null;
  }
  value = value.split('#')[0].split('?')[0];
  if (!value.startsWith('/')) return null;
  return value.slice(0, 200);
}

export function referrerHost(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).hostname.replace(/^www\./, '').slice(0, 100) || null;
  } catch {
    return null;
  }
}

export function courseIdFromPath(path: string): string | null {
  return COURSE_PATH.exec(path)?.[1] ?? null;
}

export function dailyVisitorHash(ip: string, ua: string, now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return createHmac('sha256', ANALYTICS_SECRET).update(`${day}|${ip}|${ua}`).digest('hex').slice(0, 32);
}

export interface IngestContext {
  ip: string;
  userAgent: string | undefined;
  userId?: string;
}

/** Stores a batch; returns how many events were kept (0 for bots / ignored pages). */
export async function recordTrackBatch(batch: TrackBatch, ctx: IngestContext): Promise<number> {
  if (isBotUserAgent(ctx.userAgent)) return 0;
  const ua = ctx.userAgent as string;
  const consent = batch.consent === true;
  const dailyVisitor = dailyVisitorHash(ctx.ip, ua);
  const device = deviceFromUserAgent(ua);
  const referrer = referrerHost(batch.referrer);

  const rows = [];
  for (const event of batch.events) {
    const path = cleanPath(event.path);
    if (!path || IGNORED_PATH.test(path)) continue;
    const target = event.target ? (event.target.startsWith('/') || /^https?:\/\//i.test(event.target) ? cleanPath(event.target) : event.target.slice(0, 120)) : null;
    // A course view is a page view of /courses/<id>; a course click is a
    // click whose link target is /courses/<id>.
    const courseId = event.type === 'page_view' ? courseIdFromPath(path) : target ? courseIdFromPath(target) : null;
    rows.push({
      type: event.type,
      path,
      target,
      courseId,
      dailyVisitor,
      visitorId: consent ? batch.visitorId ?? null : null,
      sessionId: consent ? batch.sessionId ?? null : null,
      userId: consent ? ctx.userId ?? null : null,
      referrer,
      device,
      locale: batch.locale ?? null,
    });
  }
  if (rows.length === 0) return 0;
  await prisma.analyticsEvent.createMany({ data: rows });
  return rows.length;
}
