/**
 * @fileoverview Admin-authored "platform update" announcements (the opt-in way to tell subscribers about a big
 * change or an important edit of an existing course). A small edit never sends anything: only an explicit
 * announcement does, and the same text can be announced only once (unique content hash), so a double click or a
 * re-submit cannot notify everyone twice. Lives elsewhere: the routes are routes/admin/adminUpdateAnnouncements.ts,
 * sending is queue.ts.
 */
import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma';
import { FRONTEND_URL } from './config';

function configuredHost(): string[] {
  try {
    return [new URL(FRONTEND_URL).host];
  } catch {
    return []; // a malformed FRONTEND_URL must not crash the server at import time
  }
}
const SITE_HOSTS = new Set([...configuredHost(), 'cdc.org.ge', 'www.cdc.org.ge']);
const SAFE_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/%?=&#+:@!$'()*,;]*$/;

/** Returns a clean site-relative path, or null when the input is not a path on this site (no external redirects). */
export function normalizeLinkPath(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (value.startsWith('/')) return SAFE_PATH.test(value) ? value : null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !SITE_HOSTS.has(url.host)) return null;
    const path = `${url.pathname}${url.search}${url.hash}`;
    return SAFE_PATH.test(path) ? path : null;
  } catch {
    return null;
  }
}

export interface AnnouncementInput {
  title: string;
  titleEn?: string;
  body: string;
  bodyEn?: string;
  linkPath?: string;
}

function hashOf(input: AnnouncementInput, linkPath: string | null): string {
  const canonical = JSON.stringify([input.title, input.titleEn ?? '', input.body, input.bodyEn ?? '', linkPath ?? '']);
  return createHash('sha256').update(canonical).digest('hex');
}

/** Stores the announcement. `created: false` means the identical text was announced before (nothing is sent again). */
export async function createAnnouncement(input: AnnouncementInput, adminId: string) {
  const linkPath = input.linkPath ? normalizeLinkPath(input.linkPath) : null;
  const contentHash = hashOf(input, linkPath);
  const existing = await prisma.platformUpdateAnnouncement.findUnique({ where: { contentHash } });
  if (existing) return { announcement: existing, created: false };
  try {
    const announcement = await prisma.platformUpdateAnnouncement.create({
      data: {
        title: input.title,
        titleEn: input.titleEn || null,
        body: input.body,
        bodyEn: input.bodyEn || null,
        linkPath,
        contentHash,
        createdById: adminId,
      },
    });
    return { announcement, created: true };
  } catch (error) {
    // Two identical submissions raced past the check above: the unique index let exactly one through.
    if ((error as { code?: string }).code === 'P2002') {
      const winner = await prisma.platformUpdateAnnouncement.findUniqueOrThrow({ where: { contentHash } });
      return { announcement: winner, created: false };
    }
    throw error;
  }
}
