// Server-only: public metadata + cover bytes of a product or course for the /api/og/product|course/[id] cards.
// Uses the same unauthenticated public API the pages call, so DRAFT / archived / unknown ids yield `null` and the
// route falls back to the generic site card - nothing private leaks into a share preview.
// The cover URL is admin-set, so it is fetched defensively: https only, no private/loopback hosts, size and time capped.
import { isIP } from 'net';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const TIMEOUT_MS = 6000;
const MAX_BYTES = 8 * 1024 * 1024;

export interface EntityMeta {
  title: string;
  titleEn: string | null;
  imageUrl: string | null;
  badge: string | null;
}

export function isValidEntityId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id);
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

async function getJson(path: string): Promise<Record<string, unknown> | null> {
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

export async function fetchProductMeta(id: string): Promise<EntityMeta | null> {
  if (!isValidEntityId(id)) return null;
  const d = await getJson(`/products/${encodeURIComponent(id)}`);
  const title = d && str(d.title);
  if (!d || !title || d.status === 'ARCHIVED' || d.status === 'DRAFT' || d.status === 'REJECTED') return null;
  return { title, titleEn: str(d.titleEn), imageUrl: str(d.imageUrl), badge: null };
}

export async function fetchCourseMeta(id: string): Promise<EntityMeta | null> {
  if (!isValidEntityId(id)) return null;
  const d = await getJson(`/courses/${encodeURIComponent(id)}`);
  const title = d && str(d.title);
  if (!d || !title) return null;
  return { title, titleEn: str(d.titleEn), imageUrl: str(d.thumbnailUrl), badge: null };
}

/** Cover bytes of an admin-set URL, or null (blocked host, non-image, too big, slow, redirect). */
export async function fetchCoverBytes(url: string | null): Promise<Buffer | null> {
  if (!url) return null;
  try {
    const u = new URL(url, url.startsWith('/') ? (process.env.NEXT_PUBLIC_SITE_URL || 'https://cdc.org.ge') : undefined);
    if (u.protocol !== 'https:' || isPrivateHost(u.hostname)) return null;
    // redirect: 'error' - a redirect could point at an internal address after the host check above.
    const res = await fetch(u, { signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
    if (!res.ok || !(res.headers.get('content-type') || '').startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 && buf.length <= MAX_BYTES ? buf : null;
  } catch {
    return null;
  }
}
