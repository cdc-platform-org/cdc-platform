/**
 * Trend intelligence — the daily brief's shape and a TOLERANT normalizer for
 * what gpt-4o actually returns (a string where an array was asked, a
 * missing field, "6-14" as a price, an unknown category…).
 * Exports: TREND_SOURCES, TrendSourceKey, TAG_COUNT, TAG_MAX_LEN, normalizeTags,
 * toStringArray, DailyTrend, DailyBrief, dailyBriefSchema, normalizeTrend,
 * normalizeBrief, BRIEF_JSON_SCHEMA.
 *
 * Rule: repair what is safe to repair (wrap/split strings into arrays,
 * defaults for text, coerce numbers), drop a trend item only when it has no
 * usable name/theme or no known product category, and never fail the whole
 * brief for one bad item. The prompt + model call live in ./brief.ts.
 */
import { z } from 'zod';
import { AGENT_CATEGORY_KEYS, AgentCategoryKey, isAgentCategoryKey } from '../productAgent/categories';

export const TREND_SOURCES = ['store', 'etsy', 'pinterest', 'calendar', 'model'] as const;
export type TrendSourceKey = (typeof TREND_SOURCES)[number];

export const TAG_COUNT = 13;
export const TAG_MAX_LEN = 20;
export const MAX_TRENDS = 15;
const NO_DATA = 'not enough data';

// Etsy-ready tag set: lowercase, deduped, ≤ 20 chars, at most 13 (topped up
// from `fallback`, e.g. the keywords, when the model gave fewer usable ones).
export function normalizeTags(tags: string[], fallback: string[] = []): string[] {
  const out: string[] = [];
  for (const raw of [...tags, ...fallback]) {
    const t = String(raw).toLowerCase().replace(/[^\p{L}\p{N}\s'&-]/gu, '').replace(/\s+/g, ' ').trim();
    if (t.length >= 2 && t.length <= TAG_MAX_LEN && !out.includes(t)) out.push(t);
    if (out.length === TAG_COUNT) break;
  }
  return out;
}

/** null/undefined -> [], "a, b\nc" -> ["a","b","c"], [x, 1] -> ["x","1"]; trimmed, deduped, empties removed. */
export function toStringArray(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.flatMap((x) => (typeof x === 'string' ? [x] : x == null ? [] : [String(x)])) : typeof v === 'string' ? v.split(/[,\n;]+/) : v == null ? [] : [String(v)];
  const out: string[] = [];
  for (const s of raw.map((x) => x.trim()).filter(Boolean)) if (!out.includes(s)) out.push(s);
  return out;
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : fallback) || fallback;

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** {min,max} | [min,max] | "6-14" | 9 -> {min,max} (swapped if reversed), undefined if nothing usable. */
function toRange(v: unknown): { min: number; max: number } | undefined {
  let lo: number | undefined;
  let hi: number | undefined;
  if (Array.isArray(v)) [lo, hi] = [num(v[0]), num(v[1] ?? v[0])];
  else if (v && typeof v === 'object') [lo, hi] = [num((v as Record<string, unknown>).min), num((v as Record<string, unknown>).max)];
  else if (typeof v === 'string') {
    const m = v.match(/[\d.]+/g);
    if (m) [lo, hi] = [num(m[0]), num(m[1] ?? m[0])];
  } else [lo, hi] = [num(v), num(v)];
  if (lo === undefined && hi === undefined) return undefined;
  const a = lo ?? (hi as number);
  const b = hi ?? a;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

function toCategory(v: unknown): AgentCategoryKey | undefined {
  const k = str(v).toUpperCase().replace(/[\s-]+/g, '_');
  return isAgentCategoryKey(k) ? k : undefined;
}

const rangeSchema = z.object({ min: z.number().min(0), max: z.number().min(0) });

const trendSchema = z.object({
  rank: z.number().int().min(1),
  name: z.string().min(2).max(160),
  styleName: z.string().min(1).max(120),
  category: z.enum(AGENT_CATEGORY_KEYS as [AgentCategoryKey, ...AgentCategoryKey[]]),
  themeEn: z.string().min(2).max(300),
  themeKa: z.string().min(1).max(300),
  keywords: z.array(z.string()).max(15),
  formats: z.array(z.string()).max(8),
  priceUsd: rangeSchema.optional(),
  priceGel: rangeSchema.optional(),
  bestsellerStructure: z.string().max(300),
  tags: z.array(z.string()).max(TAG_COUNT),
  sources: z.array(z.enum(TREND_SOURCES)).min(1),
  confidence: z.enum(['high', 'medium', 'low']),
  why: z.string().max(500),
});

/** The stored brief (TrendBriefDaily.brief). `degraded`: partial — items were dropped, fewer than 10 trends, or the model output was unusable. */
export const dailyBriefSchema = z.object({
  summary: z.string().max(2000),
  trends: z.array(trendSchema).max(MAX_TRENDS),
  styles: z.array(z.object({ name: z.string().min(1).max(120), description: z.string().max(400) })).max(12),
  priceRanges: z.array(z.object({ format: z.string().min(1).max(80), usd: rangeSchema.optional(), gel: rangeSchema.optional(), note: z.string().max(200).optional() })).max(15),
  degraded: z.boolean().optional(),
  droppedTrends: z.number().int().min(0).optional(),
  issues: z.array(z.string()).max(20).optional(),
});

export type DailyBrief = z.infer<typeof dailyBriefSchema>;
export type DailyTrend = DailyBrief['trends'][number];

/** One trend item from the model -> a valid DailyTrend, or a reason why it was dropped. */
export function normalizeTrend(raw: unknown, index: number): { trend: DailyTrend } | { dropped: string } {
  if (!raw || typeof raw !== 'object') return { dropped: `trend ${index + 1}: not an object` };
  const r = raw as Record<string, unknown>;
  const category = toCategory(r.category);
  if (!category) return { dropped: `trend ${index + 1}: unknown category "${str(r.category)}"` };
  const name = str(r.name) || str(r.styleName) || str(r.themeEn);
  const themeEn = str(r.themeEn) || name;
  if (name.length < 2 || themeEn.length < 2) return { dropped: `trend ${index + 1}: no name or theme` };
  const keywords = toStringArray(r.keywords).slice(0, 15);
  const usd = toRange(r.priceUsd);
  const gel = toRange(r.priceGel) ?? (usd ? { min: Math.round(usd.min * 2.7), max: Math.round(usd.max * 2.7) } : undefined);
  const sources = toStringArray(r.sources).filter((s): s is TrendSourceKey => (TREND_SOURCES as readonly string[]).includes(s));
  const confidence = ['high', 'medium', 'low'].includes(str(r.confidence)) ? (str(r.confidence) as DailyTrend['confidence']) : 'low';
  const trend = {
    rank: Math.round(num(r.rank) ?? index + 1) || index + 1,
    name: name.slice(0, 160),
    styleName: (str(r.styleName) || name).slice(0, 120),
    category,
    themeEn: themeEn.slice(0, 300),
    themeKa: (str(r.themeKa) || themeEn).slice(0, 300),
    keywords,
    formats: toStringArray(r.formats).slice(0, 8),
    ...(usd ? { priceUsd: usd } : {}),
    ...(gel ? { priceGel: gel } : {}),
    bestsellerStructure: (str(r.bestsellerStructure) || NO_DATA).slice(0, 300),
    tags: normalizeTags(toStringArray(r.tags), keywords),
    sources: sources.length ? sources : ['model' as const],
    confidence,
    why: str(r.why).slice(0, 500),
  };
  const check = trendSchema.safeParse(trend);
  return check.success ? { trend: check.data } : { dropped: `trend ${index + 1}: ${check.error.issues[0]?.message ?? 'invalid'}` };
}

/** Whole model answer -> stored brief. Never throws; `degraded` marks a partial result. */
export function normalizeBrief(raw: unknown): { brief: DailyBrief; dropped: number; issues: string[] } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const items = Array.isArray(r.trends) ? r.trends : r.trends && typeof r.trends === 'object' ? [r.trends] : [];
  const issues: string[] = [];
  const trends: DailyTrend[] = [];
  items.forEach((item, i) => {
    const res = normalizeTrend(item, i);
    if ('trend' in res) trends.push(res.trend);
    else issues.push(res.dropped);
  });
  trends.sort((a, b) => a.rank - b.rank);
  const ranked = trends.slice(0, MAX_TRENDS).map((t, i) => ({ ...t, rank: i + 1 }));
  const styles = (Array.isArray(r.styles) ? r.styles : [])
    .map((s) => (typeof s === 'string' ? { name: s.trim(), description: '' } : { name: str((s as Record<string, unknown>)?.name), description: str((s as Record<string, unknown>)?.description) }))
    .filter((s) => s.name)
    .slice(0, 12)
    .map((s) => ({ name: s.name.slice(0, 120), description: s.description.slice(0, 400) }));
  const priceRanges = (Array.isArray(r.priceRanges) ? r.priceRanges : [])
    .map((p) => {
      const o = (p ?? {}) as Record<string, unknown>;
      const usd = toRange(o.usd);
      const gel = toRange(o.gel) ?? (usd ? { min: Math.round(usd.min * 2.7), max: Math.round(usd.max * 2.7) } : undefined);
      return { format: str(o.format).slice(0, 80), ...(usd ? { usd } : {}), ...(gel ? { gel } : {}), ...(str(o.note) ? { note: str(o.note).slice(0, 200) } : {}) };
    })
    .filter((p) => p.format)
    .slice(0, 15);
  if (!items.length) issues.push('no trends in the answer');
  const dropped = items.length - trends.length;
  const brief: DailyBrief = {
    summary: (str(r.summary) || (ranked.length ? '' : 'The model answer had no usable trends; the raw source data is saved with this day.')).slice(0, 2000),
    trends: ranked,
    styles,
    priceRanges,
    ...(dropped > 0 || ranked.length < 10 ? { degraded: true, droppedTrends: dropped, issues: issues.slice(0, 20) } : {}),
  };
  return { brief: dailyBriefSchema.parse(brief), dropped, issues };
}

const rangeJson = { type: 'object', additionalProperties: false, required: ['min', 'max'], properties: { min: { type: 'number' }, max: { type: 'number' } } };

/** Strict JSON schema for structured outputs (every field required, no extras) — mirrors the prompt. */
export const BRIEF_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'trends', 'styles', 'priceRanges'],
  properties: {
    summary: { type: 'string' },
    trends: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['rank', 'name', 'styleName', 'category', 'themeEn', 'themeKa', 'keywords', 'formats', 'priceUsd', 'priceGel', 'bestsellerStructure', 'tags', 'sources', 'confidence', 'why'],
        properties: {
          rank: { type: 'integer' },
          name: { type: 'string' },
          styleName: { type: 'string' },
          category: { type: 'string', enum: AGENT_CATEGORY_KEYS },
          themeEn: { type: 'string' },
          themeKa: { type: 'string' },
          keywords: { type: 'array', items: { type: 'string' } },
          formats: { type: 'array', items: { type: 'string' } },
          priceUsd: rangeJson,
          priceGel: rangeJson,
          bestsellerStructure: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          sources: { type: 'array', items: { type: 'string', enum: [...TREND_SOURCES] } },
          confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
          why: { type: 'string' },
        },
      },
    },
    styles: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['name', 'description'], properties: { name: { type: 'string' }, description: { type: 'string' } } },
    },
    priceRanges: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['format', 'usd', 'gel'], properties: { format: { type: 'string' }, usd: rangeJson, gel: rangeJson } },
    },
  },
};
