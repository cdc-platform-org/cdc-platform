// Server-only helpers for the share preview of a public children's book (/book/<token>): the metadata
// the <meta og:*> tags need, and the cover bytes the 1200x630 card embeds. Used by pages/book/[token].tsx
// (getServerSideProps) and pages/api/og/book/[token].tsx. The browser-side reader keeps using
// src/services/childrensBookService.ts; nothing here is imported by client code.
//
// Privacy: the share token is the access key and the parent can switch it off, so a revoked/unknown token
// yields `null` (callers then fall back to the generic site preview) and only what the public reader page
// already shows (title, hero name, blurb) is exposed - never the owner, photos or settings.

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const FETCH_TIMEOUT_MS = 6000;
const MAX_COVER_BYTES = 8 * 1024 * 1024;

export interface SharedBookMeta {
  title: string;
  language: 'KA' | 'EN';
  heroName: string | null;
  description: string;
}

export function isValidShareToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

async function fetchWithTimeout(url: string): Promise<Response | null> {
  try {
    return await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: '*/*' } });
  } catch {
    return null;
  }
}

/** Public metadata of a shared book, or null when the token is unknown/switched off. */
export async function fetchSharedBookMeta(token: string): Promise<SharedBookMeta | null> {
  if (!isValidShareToken(token)) return null;
  const res = await fetchWithTimeout(`${API_BASE}/childrens-books/shared/${encodeURIComponent(token)}`);
  if (!res || !res.ok) return null;
  try {
    const data = (await res.json())?.data;
    if (!data || typeof data.title !== 'string' || !data.title.trim()) return null;
    const language: 'KA' | 'EN' = data.language === 'EN' ? 'EN' : 'KA';
    const heroName = typeof data.heroName === 'string' && data.heroName.trim() ? data.heroName.trim() : null;
    const blurb = typeof data.blurb === 'string' ? data.blurb : '';
    const dedication = typeof data.dedication === 'string' ? data.dedication : '';
    const fallback = language === 'EN'
      ? `A personal children's story${heroName ? ` starring ${heroName}` : ''}. Read it and listen to it, created on CDC.`
      : `პერსონალური საბავშვო ზღაპარი${heroName ? ` — გმირი ${heroName}` : ''}. წაიკითხეთ და მოისმინეთ, შექმნილია CDC-ზე.`;
    return { title: clip(data.title, 90), language, heroName, description: clip(blurb || dedication || fallback, 200) };
  } catch {
    return null;
  }
}

/** The cover as bytes + mime, or null when unavailable. Capped so a bad upstream cannot exhaust memory. */
export async function fetchSharedBookCover(token: string): Promise<{ buffer: Buffer; mime: string } | null> {
  if (!isValidShareToken(token)) return null;
  const res = await fetchWithTimeout(`${API_BASE}/childrens-books/shared/${encodeURIComponent(token)}/cover`);
  if (!res || !res.ok) return null;
  const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!mime.startsWith('image/')) return null;
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length === 0 || buffer.length > MAX_COVER_BYTES) return null;
  return { buffer, mime };
}
