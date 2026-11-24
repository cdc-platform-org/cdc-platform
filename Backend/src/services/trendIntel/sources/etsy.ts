/**
 * Trend source (b) — Etsy Open API v3, keyword search of active listings
 * (findAllListingsActive) for a rotating set of seed keywords.
 * Exports: SEED_KEYWORDS, seedKeywordsForDay, collectEtsySignals, summarizeListings,
 * EtsyKeywordSignal, EtsyListing, etsyApiKeyHeader.
 *
 * Etsy exposes no sales numbers, so everything here is a PROXY: the
 * top-ranked results ("score" sort) and their favourite counts. The brief
 * must label it that way. No Etsy web pages are scraped (ToS) — API only,
 * through ApiLimiter (5 QPS, daily cap). Skipped (source "off") when
 * ETSY_API_KEY is not set.
 */
import { ApiLimiter, DailyCapReached } from '../limiter';

const ETSY_BASE = 'https://openapi.etsy.com/v3/application';
const RESULTS_PER_KEYWORD = 50;
const KEYWORDS_PER_DAY = 12;

// Seed searches per product family. TREND_SEED_KEYWORDS (comma separated)
// replaces the whole list.
export const SEED_KEYWORDS: string[] = [
  'wall art set of 3',
  'gallery wall prints',
  'minimalist line art print',
  'wabi sabi wall art',
  'boho abstract print',
  'printable coloring pages',
  'coloring book for adults',
  'bold and easy coloring pages',
  'kids coloring pages printable',
  'sublimation png',
  'mug wrap sublimation',
  'tshirt design png',
  'tote bag design png',
  'sticker sheet printable',
  'digital planner',
  'printable planner',
  'resume template',
  'wedding invitation template',
  'business card template',
  'nursery wall art',
  'kitchen wall art',
  'cozy aesthetic print',
  'vintage botanical print',
  'christmas printable',
];

export function seedKeywordsForDay(day: string, override = process.env.TREND_SEED_KEYWORDS): string[] {
  const list = override?.trim() ? override.split(',').map((s) => s.trim()).filter(Boolean) : SEED_KEYWORDS;
  if (list.length <= KEYWORDS_PER_DAY) return list;
  // Rotate through the list so every keyword is covered every few days.
  const dayIndex = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const start = (dayIndex * KEYWORDS_PER_DAY) % list.length;
  return Array.from({ length: KEYWORDS_PER_DAY }, (_, i) => list[(start + i) % list.length]);
}

export interface EtsyListing {
  title: string;
  description?: string;
  tags?: string[];
  num_favorers?: number;
  price?: { amount: number; divisor: number; currency_code: string };
}

export interface EtsyKeywordSignal {
  keyword: string;
  listings: number;
  priceUsd: { p25: number; median: number; p75: number } | null;
  medianFavorers: number;
  topTags: Array<{ tag: string; count: number }>;
  // How many files/pages/prints top listings say they include.
  packSizes: Array<{ size: number; unit: string; count: number }>;
  topTitles: Array<{ title: string; favorers: number }>;
}

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)))];

const PACK_RE = /\b(?:set of|bundle of)\s*(\d{1,3})\b|\b(\d{1,3})\s*(pages?|prints?|designs?|stickers?|files?|png|sheets?|sizes?)\b/gi;

export function summarizeListings(keyword: string, listings: EtsyListing[]): EtsyKeywordSignal {
  const prices = listings
    .filter((l) => l.price && l.price.currency_code === 'USD' && l.price.divisor > 0)
    .map((l) => l.price!.amount / l.price!.divisor)
    .sort((a, b) => a - b);
  const favs = listings.map((l) => l.num_favorers ?? 0).sort((a, b) => a - b);
  const tags = new Map<string, number>();
  const packs = new Map<string, { size: number; unit: string; count: number }>();
  for (const l of listings) {
    for (const t of new Set((l.tags ?? []).map((x) => x.toLowerCase().trim()).filter(Boolean))) tags.set(t, (tags.get(t) ?? 0) + 1);
    const text = `${l.title} ${(l.description ?? '').slice(0, 500)}`;
    for (const m of text.matchAll(PACK_RE)) {
      const size = Number(m[1] ?? m[2]);
      const unit = m[1] ? 'set' : (m[3] ?? '').toLowerCase().replace(/s$/, '');
      if (!size || size > 500) continue;
      const key = `${size}-${unit}`;
      const p = packs.get(key) ?? { size, unit, count: 0 };
      p.count += 1;
      packs.set(key, p);
    }
  }
  return {
    keyword,
    listings: listings.length,
    priceUsd: prices.length ? { p25: quantile(prices, 0.25), median: quantile(prices, 0.5), p75: quantile(prices, 0.75) } : null,
    medianFavorers: favs.length ? quantile(favs, 0.5) : 0,
    topTags: [...tags.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([tag, count]) => ({ tag, count })),
    packSizes: [...packs.values()].sort((a, b) => b.count - a.count).slice(0, 8),
    topTitles: [...listings]
      .sort((a, b) => (b.num_favorers ?? 0) - (a.num_favorers ?? 0))
      .slice(0, 5)
      .map((l) => ({ title: l.title.slice(0, 140), favorers: l.num_favorers ?? 0 })),
  };
}

// Etsy's x-api-key is the app keystring, or "keystring:shared_secret" when
// ETSY_SHARED_SECRET is set (Etsy's newer requirement for v3 calls).
export function etsyApiKeyHeader(key = process.env.ETSY_API_KEY, secret = process.env.ETSY_SHARED_SECRET): string | null {
  const k = (key ?? '').trim();
  if (!k) return null;
  const s = (secret ?? '').trim();
  return s && !k.includes(':') ? `${k}:${s}` : k;
}

// One limiter per process for ALL Etsy calls (trends + the shop publisher in
// services/etsy/): Etsy allows 5 QPS and 10,000 calls/day per app; we stay
// at 5,000/day.
export const etsyApiLimiter = new ApiLimiter('etsy', 5, 5_000);

export async function collectEtsySignals(
  day: string,
  deps: { fetchImpl?: typeof fetch; apiKey?: string | null; limiter?: ApiLimiter } = {}
): Promise<{ status: 'on' | 'off' | 'error'; signals: EtsyKeywordSignal[]; error?: string }> {
  const key = deps.apiKey === undefined ? etsyApiKeyHeader() : deps.apiKey;
  if (!key) return { status: 'off', signals: [] };
  const doFetch = deps.fetchImpl ?? fetch;
  const lim = deps.limiter ?? etsyApiLimiter;
  const signals: EtsyKeywordSignal[] = [];
  let lastError: string | undefined;
  for (const keyword of seedKeywordsForDay(day)) {
    try {
      await lim.take();
      const url = `${ETSY_BASE}/listings/active?${new URLSearchParams({ keywords: keyword, sort_on: 'score', limit: String(RESULTS_PER_KEYWORD) })}`;
      const res = await doFetch(url, { headers: { 'x-api-key': key, Accept: 'application/json' } });
      if (res.status === 401 || res.status === 403) return { status: 'error', signals, error: `Etsy API rejected the key (HTTP ${res.status}).` };
      if (!res.ok) {
        lastError = `HTTP ${res.status} for "${keyword}"`;
        continue;
      }
      const body = (await res.json()) as { results?: EtsyListing[] };
      signals.push(summarizeListings(keyword, body.results ?? []));
    } catch (err) {
      if (err instanceof DailyCapReached) {
        lastError = err.message;
        break;
      }
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  if (!signals.length && lastError) return { status: 'error', signals, error: lastError };
  return { status: 'on', signals, ...(lastError ? { error: lastError } : {}) };
}
