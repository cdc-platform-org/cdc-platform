/**
 * Trend intelligence — the daily brief: zod schema and the gpt-4o ('main'
 * tier) call that turns raw signals into it.
 * Exports: dailyBriefSchema, DailyBrief, DailyTrend, TrendSourceKey, normalizeTags,
 * writeDailyBrief, RawSignals.
 *
 * The model only sees aggregates (no personal data). Each finding names
 * the sources it rests on and a confidence; Etsy numbers are favourites /
 * ranking proxies, never sales. Tags follow Etsy's rules: 13 tags, each at
 * most 20 characters.
 */
import { z } from 'zod';
import { RunCost, writeJson } from '../productAgent/ai';
import { AGENT_CATEGORIES, AGENT_CATEGORY_KEYS, AgentCategoryKey } from '../productAgent/categories';
import type { CalendarEvent } from './calendar';
import type { EtsyKeywordSignal } from './sources/etsy';
import type { PinterestTrend } from './sources/pinterest';
import type { StoreSignals } from './sources/store';

export const TREND_SOURCES = ['store', 'etsy', 'pinterest', 'calendar', 'model'] as const;
export type TrendSourceKey = (typeof TREND_SOURCES)[number];

export const TAG_COUNT = 13;
export const TAG_MAX_LEN = 20;

// Etsy-ready tag set: lowercase, deduped, ≤ 20 chars, exactly 13 (padded
// from `fallback` when the model gave fewer usable ones).
export function normalizeTags(tags: string[], fallback: string[] = []): string[] {
  const out: string[] = [];
  for (const raw of [...tags, ...fallback]) {
    const t = raw.toLowerCase().replace(/[^\p{L}\p{N}\s'&-]/gu, '').replace(/\s+/g, ' ').trim();
    if (t.length >= 2 && t.length <= TAG_MAX_LEN && !out.includes(t)) out.push(t);
    if (out.length === TAG_COUNT) break;
  }
  return out;
}

const range = z.object({ min: z.number().min(0), max: z.number().min(0) }).refine((r) => r.max >= r.min, 'max must be >= min');

const trendSchema = z.object({
  rank: z.number().int().min(1).max(20),
  name: z.string().min(3).max(120),
  styleName: z.string().min(3).max(80),
  category: z.enum(AGENT_CATEGORY_KEYS as [AgentCategoryKey, ...AgentCategoryKey[]]),
  themeEn: z.string().min(5).max(200),
  themeKa: z.string().min(2).max(200),
  keywords: z.array(z.string().min(2).max(60)).min(3).max(15),
  formats: z.array(z.string().min(2).max(60)).min(1).max(8),
  priceUsd: range,
  priceGel: range,
  bestsellerStructure: z.string().min(5).max(300),
  tags: z.array(z.string()).min(TAG_COUNT).max(25),
  sources: z.array(z.enum(TREND_SOURCES)).min(1),
  confidence: z.enum(['high', 'medium', 'low']),
  why: z.string().min(10).max(400),
});

export const dailyBriefSchema = z.object({
  summary: z.string().min(20).max(1500),
  trends: z.array(trendSchema).min(10).max(15),
  styles: z.array(z.object({ name: z.string().min(3).max(80), description: z.string().min(5).max(300) })).min(3).max(12),
  priceRanges: z.array(z.object({ format: z.string().min(2).max(60), usd: range, gel: range, note: z.string().max(200).optional() })).min(3).max(15),
});

export type DailyBrief = z.infer<typeof dailyBriefSchema>;
export type DailyTrend = DailyBrief['trends'][number];

export interface RawSignals {
  day: string;
  store: StoreSignals | null;
  etsy: EtsyKeywordSignal[];
  pinterest: PinterestTrend[];
  calendar: CalendarEvent[];
  sourceStatus: Record<Exclude<TrendSourceKey, 'model'>, 'on' | 'off' | 'error'>;
}

const SYSTEM = `You are the trend and bestseller analyst for CDC Studio, a shop of printable and digital design products (wall art, coloring books, planners, templates, print-on-demand PNGs for t-shirts, mugs and tote bags, sticker sheets). Buyers: Georgia (prices in GEL) and international (Etsy, USD).
Write today's brief from the data given. Rules:
- Base every finding on the data and name its sources: "store" (our real sales), "etsy" (Etsy API ranking and favourites — a popularity PROXY, Etsy shares no sales numbers; never call it sales), "pinterest" (search growth), "calendar" (upcoming occasions), "model" (your own market knowledge, use when data is thin and lower the confidence).
- confidence: high = at least two data sources agree; medium = one data source; low = mostly model knowledge.
- Exactly 10 to 15 trends, ranked best first. category must be one of: ${AGENT_CATEGORY_KEYS.join(', ')}.
- styleName: a short market style label (e.g. "Wabi-Sabi Abstract", "Bold & Easy Coloring", "Cozy Aesthetic", "Minimalist Line Art").
- themeEn: concrete art direction for our generator (subjects, palette, style) — never a named artist, brand, franchise or character. themeKa: the same as a short Georgian label.
- priceUsd / priceGel: a sensible price range for this product (1 USD ~ 2.7 GEL); bestsellerStructure: what top listings bundle (e.g. "set of 3 prints, 5 ratios, 300 DPI" or "50 pages, A4 + Letter").
- tags: 13 Etsy tags, each at most 20 characters, no duplicates, buyer search phrases.
- styles: the style names you used with a one-line description. priceRanges: per format (USD and GEL).
Return JSON only: {"summary": string, "trends": [...], "styles": [...], "priceRanges": [...]}`;

function compactSignals(s: RawSignals): string {
  return JSON.stringify({
    day: s.day,
    sourceStatus: s.sourceStatus,
    store: s.store,
    etsy: s.etsy.map((k) => ({ ...k, topTags: k.topTags.slice(0, 15) })),
    pinterest: s.pinterest.slice(0, 40),
    calendar: s.calendar.slice(0, 15),
    ourCategories: AGENT_CATEGORY_KEYS.map((k) => `${k}: ${AGENT_CATEGORIES[k].labelEn}`),
  });
}

export async function writeDailyBrief(signals: RawSignals, cost: RunCost): Promise<DailyBrief> {
  const brief = await writeJson(cost, SYSTEM, `Data:\n${compactSignals(signals)}`, dailyBriefSchema, {
    tier: 'main',
    priority: 'background',
    label: 'trend-intel:daily-brief',
  });
  // Code, not the model, enforces Etsy's tag rules and the rank order.
  brief.trends = brief.trends
    .sort((a, b) => a.rank - b.rank)
    .map((t, i) => ({ ...t, rank: i + 1, tags: normalizeTags(t.tags, t.keywords) }));
  return brief;
}
