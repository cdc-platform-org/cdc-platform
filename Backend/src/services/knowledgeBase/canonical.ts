/**
 * Knowledge base - the identity of a document across versions and the fingerprint of its text (pure, no I/O).
 * Exports: TRASH_REASON, normalizeForHash, contentHashOf, sha256Hex, canonicalKeyFor, topicSlug, versionedName, isTextSourceUrl.
 *
 * canonicalKey = WHAT a document is, whatever its version:
 *   url:<normalized origin>     a note derived from one page / video (tracking parameters, fragment, trailing slash removed;
 *                               every address form of one YouTube video - youtu.be, /shorts/, /embed/, m. - is the same identity)
 *   topic:<folder>/<topic slug> a curated note with no single origin (bulk import, a pasted transcript without an address)
 *   file:<sourceFilename>       an uploaded file (its name was always its identity: re-uploading it was a re-sync)
 * contentHash = sha256 of the normalized text: every run of ASCII whitespace becomes one space and outer spaces go. The migration
 * 20261218170000_knowledge_lifecycle_versions computes the same value in SQL for the documents that existed before, so the two must
 * stay identical (ASCII whitespace only, no Unicode trim) - __tests__/versioning.test.ts checks it against the database.
 */
import { createHash } from 'crypto';
import { normalizeSourceUrl } from '../knowledgeCurator/urlGuard';

/** Why a document is in the trash (Georgian: the admin reads it in the "ურნა" tab). */
export const TRASH_REASON = {
  SUPERSEDED: 'ჩანაცვლდა განახლებული ვერსიით',
  RESTORED_OLDER: 'ჩანაცვლდა აღდგენილი წინა ვერსიით',
  STALE: 'მოძველებული მასალა',
  ADMIN: 'ადმინისტრატორმა გადაიტანა ურნაში',
  AGENT_BROKEN_LINK: 'წყაროს ბმული ზედიზედ ორ შემოწმებაზე ვერ გაიხსნა',
  THIRD_PARTY_MEDIA: 'მესამე მხარის ვიდეო ან ფოტო საიტზე არ ქვეყნდება',
  deadLink: (status: number) => `ბმული აღარ არის ხელმისაწვდომი (${status})`,
} as const;

export function normalizeForHash(text: string): string {
  return text.replace(/[ \t\n\r\f\v]+/g, ' ').replace(/^ +| +$/g, '');
}

export const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** The fingerprint of a document made of these rows (joined like the migration joins them). */
export function contentHashOf(rows: readonly string[]): string {
  return sha256Hex(normalizeForHash(rows.join('\n\n')));
}

// Parameters that never change WHICH page or video an address names.
const NOISE_PARAMS = /^(utm_|fbclid$|gclid$|mc_|si$|t$|feature$|pp$|ref$|ref_src$)/i;

/** "Georgian title, v2!" -> "georgian-title-v2"; Georgian letters are kept (a Latin-only slug would be empty for them). */
export function topicSlug(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'note';
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,20}$/;

/** "https://www.youtube.com/watch?v=<id>" for any address form of one YouTube video; null for anything else. */
function youtubeWatchUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const path = url.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (host === 'youtu.be') id = path[0] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = path[0] === 'watch' ? url.searchParams.get('v') : ['shorts', 'embed', 'live', 'v'].includes(path[0] ?? '') ? path[1] ?? null : null;
  return id && YOUTUBE_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

export function canonicalKeyFor(input: { originUrl?: string | null; folderSlug?: string | null; topic?: string | null; sourceFilename?: string | null }): string {
  if (input.originUrl?.trim()) {
    const video = youtubeWatchUrl(input.originUrl.trim());
    if (video) return `url:${video}`;
    let normalized = normalizeSourceUrl(input.originUrl.trim());
    try {
      const url = new URL(normalized);
      for (const key of [...url.searchParams.keys()]) if (NOISE_PARAMS.test(key)) url.searchParams.delete(key);
      normalized = url.href.replace(/\/$/, '');
    } catch {
      // normalizeSourceUrl already lower-cased a value that is not a URL; keep it
    }
    return `url:${normalized}`;
  }
  if (input.topic?.trim()) return `topic:${input.folderSlug || 'uncategorized'}/${topicSlug(input.topic)}`;
  if (input.sourceFilename) return `file:${input.sourceFilename}`;
  throw new Error('canonicalKeyFor needs an origin, a topic or a file name.');
}

/** The name an older version moves to so the current one keeps the stable name ("intro.md" -> "intro.md~v1"). */
export const versionedName = (sourceFilename: string, version: number): string => `${sourceFilename}~v${version}`;

/** Sources whose TEXT is compared at a freshness check (plain text / Markdown; an HTML page is only checked for being alive). */
export function isTextSourceUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    return /(\.md|\.mdx|\.txt)$/i.test(new URL(raw).pathname);
  } catch {
    return false;
  }
}
