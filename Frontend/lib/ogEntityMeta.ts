// Server-only: public title + cover of a product, course, article or live training for the /api/og/<kind>/<id> share images
// (lib/ogEntityRoute.ts), and the defensive cover fetch they and lib/ogPageCovers.ts share.
// Uses the same unauthenticated public API the pages call, so DRAFT / archived / unknown ids yield `null` and the
// route falls back to the generic site card - nothing private leaks into a share preview.
// Language rule = the site's (src/utils/courseImages.ts): Georgian -> the Georgian title / image, every other language -> the
// English twin, an empty one falls back to the other.
// The cover URL is admin-set, so it is fetched defensively: https only, no private/loopback hosts, size and time capped.
import { isIP } from 'net';
import { SITE_URL } from '../src/utils/seo';
import { courseHeroImage, localeImage } from '../src/utils/courseImages';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
// Blog slugs are ASCII (Backend utils/slugify.ts, or post-<hex> for Georgian titles); a post id also matches.
const SLUG_RE = /^[A-Za-z0-9_-]{1,120}$/;
const TIMEOUT_MS = 6000;
const MAX_BYTES = 8 * 1024 * 1024;

/** Already resolved for the share's language. */
export interface EntityMeta {
  title: string;
  imageUrl: string | null;
}

export function isValidEntityId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id);
}

export function isValidSlug(slug: unknown): slug is string {
  return typeof slug === 'string' && SLUG_RE.test(slug);
}

export function isPrivateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (isIP(h) === 4) {
    const [a, b] = h.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (isIP(h) === 6) return h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:');
  return false;
}

/** `data` of a public API answer, or null (non-2xx, not JSON, slow, unreachable). */
export async function getJson(path: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const data = (await res.json())?.data;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
// Image URLs are never cut (a cut URL fetches nothing); an absurdly long one is dropped instead.
const urlOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() && v.length <= 2048 ? v.trim() : null);

const lang = (en: boolean) => (en ? 'en' : 'ka');

export async function fetchProductMeta(id: string, en = false): Promise<EntityMeta | null> {
  if (!isValidEntityId(id)) return null;
  const d = await getJson(`/products/${encodeURIComponent(id)}`);
  const title = d && str(d.title);
  if (!d || !title || d.status === 'ARCHIVED' || d.status === 'DRAFT' || d.status === 'REJECTED') return null;
  return { title: (en && str(d.titleEn)) || title, imageUrl: urlOf(d.imageUrl) };
}

export async function fetchCourseMeta(id: string, en = false): Promise<EntityMeta | null> {
  if (!isValidEntityId(id)) return null;
  const d = await getJson(`/courses/${encodeURIComponent(id)}`);
  const title = d && str(d.title);
  if (!d || !title) return null;
  // The wide hero cover first (it is the course's banner), the card thumbnail when there is none.
  const images = { coverImageUrl: urlOf(d.coverImageUrl), coverImageUrlEn: urlOf(d.coverImageUrlEn), thumbnailUrl: urlOf(d.thumbnailUrl), thumbnailUrlEn: urlOf(d.thumbnailUrlEn) };
  return { title: (en && str(d.titleEn)) || title, imageUrl: courseHeroImage(images, lang(en)) ?? null };
}

/** A published blog post (the public endpoint hides drafts from anonymous callers). */
export async function fetchBlogMeta(slug: string, en = false): Promise<EntityMeta | null> {
  if (!isValidSlug(slug)) return null;
  const d = await getJson(`/blog/${encodeURIComponent(slug)}`);
  const title = d && str(d.title);
  if (!d || !title) return null;
  return { title: (en && str(d.titleEn)) || title, imageUrl: localeImage(urlOf(d.imageUrl), urlOf(d.imageUrlEn), lang(en)) ?? null };
}

/** A published live training (the public endpoint hides unpublished ones from anonymous callers). */
export async function fetchLiveTrainingMeta(id: string, en = false): Promise<EntityMeta | null> {
  if (!isValidEntityId(id)) return null;
  const d = await getJson(`/live-trainings/${encodeURIComponent(id)}`);
  const title = d && str(d.title);
  if (!d || !title) return null;
  return { title: (en && str(d.titleEn)) || title, imageUrl: localeImage(urlOf(d.thumbnailUrl), urlOf(d.thumbnailUrlEn), lang(en)) ?? null };
}

// Raster formats sharp decodes cheaply; svg / tiff / anything else is refused before it is decoded.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];

/** The body, read as a stream and dropped the moment it passes `max` bytes (a gzip/brotli bomb never fills memory). */
async function readCapped(res: Response, max: number): Promise<Buffer | null> {
  if (Number(res.headers.get('content-length') || 0) > max) return null;
  const reader = res.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return total > 0 ? Buffer.concat(chunks) : null;
}

/** Cover bytes of an admin-set URL, or null (blocked host, non-raster type, too big, slow, redirect). */
export async function fetchCoverBytes(url: string | null): Promise<Buffer | null> {
  if (!url) return null;
  try {
    const u = new URL(url, url.startsWith('/') ? SITE_URL : undefined);
    if (u.protocol !== 'https:' || isPrivateHost(u.hostname)) return null;
    // redirect: 'error' - a redirect could point at an internal address after the host check above.
    const res = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error', headers: { 'Accept-Encoding': 'identity' } });
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !IMAGE_TYPES.includes(type)) return null;
    return await readCapped(res, MAX_BYTES);
  } catch {
    return null;
  }
}
