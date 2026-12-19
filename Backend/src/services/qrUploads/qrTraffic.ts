/**
 * Service (qrUploads). Counted QR file links and the monthly traffic cap.
 * A file uploaded through the QR generator gets a short random publicId; the QR holds `<base>/q/<publicId>` (routes/qrFiles.ts),
 * which counts the open and redirects to the CDN file. Each counted open adds the file's size to the owner's month
 * (qr_traffic_months); once the month reaches the tier's cap (qrLimits.ts) the link answers "limit reached" until the next month.
 * Limits of this design, on purpose: the redirect reveals the CDN url, so someone who copies it bypasses the count (a signed,
 * separate CDN zone would close that; owner infra step). Codes made before 2026-12-17 hold the CDN url and are not counted.
 * Griefing: the count is billed to the code's owner, so a stranger could try to burn it. One visitor (IP) is counted once per code
 * per 24 h, so burning a 20 GB month with a 50 MB video takes about 400 different IPs in one day.
 * The photo viewer (qrViewer.ts) counts its opens through the same countQrOpen, with its own dedupe key.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { BACKEND_URL } from '../../utils/env';
import { QR_TIER_LIMITS, qrTierOf } from './qrLimits';

const PUBLIC_ID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const PUBLIC_ID_LENGTH = 10;
const PUBLIC_ID_RE = /^[A-Za-z0-9]{10}$/;
export const isQrPublicId = (value: string): boolean => PUBLIC_ID_RE.test(value);

/** 10 base62 characters (~59 bits): not guessable, short enough to keep the QR sparse. */
export function newQrPublicId(): string {
  let id = '';
  for (let i = 0; i < PUBLIC_ID_LENGTH; i++) id += PUBLIC_ID_ALPHABET[crypto.randomInt(PUBLIC_ID_ALPHABET.length)];
  return id;
}

/** Base of the short link (env QR_LINK_BASE_URL, e.g. a short custom domain on this API); falls back to BACKEND_URL. */
export function qrLinkBase(): string {
  const raw = process.env.QR_LINK_BASE_URL?.trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' || u.protocol === 'http:') return `${u.origin}${u.pathname}`.replace(/\/$/, '');
    } catch { /* fall back */ }
  }
  return BACKEND_URL;
}

export const qrShortLink = (publicId: string) => `${qrLinkBase()}/q/${publicId}`;

export const monthKey = (now = new Date()) => now.toISOString().slice(0, 7);

export async function qrTrafficUsed(userId: string, now = new Date()): Promise<number> {
  const row = await prisma.qrTrafficMonth.findUnique({ where: { userId_month: { userId, month: monthKey(now) } }, select: { bytes: true } });
  return row ? Number(row.bytes) : 0;
}

// The same visitor opening the same code again within 24 h is counted once (re-scans, a player reloading, someone looping requests).
// In memory: this API runs as one instance; a restart only means a few extra counts. Capped in size so a flood of IPs cannot grow
// it without bound (the oldest entries go first; Map keeps insertion order).
const DEDUPE_MS = 24 * 60 * 60 * 1000;
const DEDUPE_MAX_ENTRIES = 200_000;
const recentOpens = new Map<string, number>();
setInterval(() => {
  const now = Date.now();
  for (const [key, until] of recentOpens) if (until <= now) recentOpens.delete(key);
}, 10 * 60 * 1000).unref();

/** The client address without a port: some proxies write "ip:port" into X-Forwarded-For, which would make every connection new. */
export function visitorKey(ip: string | undefined): string {
  if (!ip) return 'unknown';
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(ip);
  if (v4) return v4[1];
  const v6 = /^\[([0-9a-fA-F:]+)\](?::\d+)?$/.exec(ip);
  return v6 ? v6[1] : ip;
}

export type QrOpenResult = { status: 'ok'; url: string } | { status: 'missing' } | { status: 'limit' };

/**
 * Adds `bytes` to the owner's month unless the month already reached `capBytes` (null = not capped). The same `dedupeKey`
 * (link + visitor) counts once per 24 h. The add-and-check is one SQL statement, so parallel opens cannot all slip past the cap;
 * the open that crosses it is still served (overshoot at most one file).
 */
export async function countQrOpen(params: { userId: string; bytes: number; capBytes: number | null; dedupeKey: string; now: Date }): Promise<'ok' | 'limit'> {
  const { userId, bytes, capBytes, dedupeKey, now } = params;
  if ((recentOpens.get(dedupeKey) ?? 0) > now.getTime()) return 'ok';
  const capParam = BigInt(capBytes ?? Number.MAX_SAFE_INTEGER);
  const updated = await prisma.$queryRaw<{ bytes: bigint }[]>`
    INSERT INTO "qr_traffic_months" ("userId", "month", "bytes", "updatedAt")
    VALUES (${userId}, ${monthKey(now)}, ${BigInt(bytes)}, NOW())
    ON CONFLICT ("userId", "month") DO UPDATE
      SET "bytes" = "qr_traffic_months"."bytes" + EXCLUDED."bytes", "updatedAt" = NOW()
      WHERE "qr_traffic_months"."bytes" < ${capParam}
    RETURNING "bytes"`;
  if (updated.length === 0) return 'limit';
  if (recentOpens.size >= DEDUPE_MAX_ENTRIES) recentOpens.delete(recentOpens.keys().next().value as string);
  recentOpens.set(dedupeKey, now.getTime() + DEDUPE_MS);
  return 'ok';
}

/** Resolves a short link. `count` is false for HEAD requests. */
export async function openQrFile(publicId: string, visitor: string, { count, now = new Date() }: { count: boolean; now?: Date }): Promise<QrOpenResult> {
  if (!PUBLIC_ID_RE.test(publicId)) return { status: 'missing' };
  const row = await prisma.qrUpload.findUnique({ where: { publicId }, select: { userId: true, url: true, sizeBytes: true, deletedAt: true } });
  if (!row || row.deletedAt) return { status: 'missing' };
  if (!count) return { status: 'ok', url: row.url };
  const capBytes = QR_TIER_LIMITS[await qrTierOf(row.userId, now)].trafficBytesPerMonth;
  const counted = await countQrOpen({ userId: row.userId, bytes: row.sizeBytes, capBytes, dedupeKey: `${publicId}:${visitor}`, now });
  return counted === 'ok' ? { status: 'ok', url: row.url } : { status: 'limit' };
}

/** Test helper: forget remembered opens. */
export function resetQrOpenDedupe(): void {
  recentOpens.clear();
}
