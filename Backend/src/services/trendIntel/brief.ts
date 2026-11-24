/**
 * Trend intelligence — the gpt-4o ('main' tier) call that turns raw signals
 * into the daily brief.
 * Exports: RawSignals, writeDailyBrief, BRIEF_SYSTEM_PROMPT, plus re-exports of
 * ./briefSchema (shape, tolerant normalizer, tag rules).
 *
 * Robustness (fix for "trends.0.formats: Expected array, received string"):
 *  1. the prompt spells out the exact JSON shape with an example object;
 *  2. structured outputs (json_schema, strict) are requested, falling back
 *     to plain JSON mode if the deployment rejects them;
 *  3. the answer goes through a tolerant normalizer — bad items are dropped,
 *     not the whole brief; one repair round if nothing usable came back;
 *  4. if it is still unusable the result is a degraded (partial) brief,
 *     never an exception, so the day keeps its source data.
 * The model only sees aggregates (no personal data).
 */
import { gatewayChat, GatewayError } from '../aiGateway';
import { RunCost } from '../productAgent/ai';
import { AGENT_CATEGORIES, AGENT_CATEGORY_KEYS } from '../productAgent/categories';
import type { CalendarEvent } from './calendar';
import type { EtsyKeywordSignal } from './sources/etsy';
import type { PinterestTrend } from './sources/pinterest';
import type { StoreSignals } from './sources/store';
import { BRIEF_JSON_SCHEMA, DailyBrief, normalizeBrief, TrendSourceKey } from './briefSchema';

export * from './briefSchema';

export interface RawSignals {
  performanceFeedback?: string[];
  day: string;
  store: StoreSignals | null;
  etsy: EtsyKeywordSignal[];
  pinterest: PinterestTrend[];
  calendar: CalendarEvent[];
  sourceStatus: Record<Exclude<TrendSourceKey, 'model'>, 'on' | 'off' | 'error'>;
}

const EXAMPLE_TREND = {
  rank: 1,
  name: 'Wabi-sabi neutral abstracts',
  styleName: 'Wabi-Sabi Abstract',
  category: 'PRINTS',
  themeEn: 'organic wabi-sabi shapes in clay, sand and charcoal, textured paper look',
  themeKa: 'ვაბი-საბი ნეიტრალური აბსტრაქცია',
  keywords: ['wabi sabi wall art', 'neutral abstract print', 'japandi decor'],
  formats: ['set of 3 prints', 'single print'],
  priceUsd: { min: 6, max: 14 },
  priceGel: { min: 16, max: 38 },
  bestsellerStructure: 'set of 3 prints, 5 ratios, 300 DPI',
  tags: ['wabi sabi art', 'neutral wall art', 'japandi print', 'abstract set of 3', 'earthy tones', 'minimalist decor', 'boho abstract', 'living room art', 'printable art', 'organic shapes', 'beige wall art', 'modern art print', 'digital download'],
  sources: ['etsy', 'calendar'],
  confidence: 'medium',
  why: 'Top-ranked Etsy listings for "wabi sabi wall art" are sets of 3 with high favourites; neutral decor peaks before New Year.',
};

export const BRIEF_SYSTEM_PROMPT = `You are the trend and bestseller analyst for CDC Studio, a shop of printable and digital design products (wall art, coloring books, planners, templates, print-on-demand PNGs for t-shirts, mugs and tote bags, sticker sheets). Buyers: Georgia (prices in GEL) and international (Etsy, USD).
Write today's brief from the data given. Rules:
- Base every finding on the data and name its sources: "store" (our real sales), "etsy" (Etsy API ranking and favourites — a popularity PROXY, Etsy shares no sales numbers; never call it sales), "pinterest" (search growth), "calendar" (upcoming occasions), "model" (your own market knowledge, use when data is thin and lower the confidence).
- confidence: "high" = at least two data sources agree; "medium" = one data source; "low" = mostly model knowledge.
- 10 to 15 trends, ranked best first.
- themeEn: concrete art direction for our generator (subjects, palette, style) — never a named artist, brand, franchise or character. themeKa: the same as a short Georgian label.

Return ONE JSON object with EXACTLY this shape (every field required, these types, no extra fields):
{
  "summary": string,                       // 3-5 sentences
  "trends": [                              // 10-15 items
    {
      "rank": integer,                     // 1 = best
      "name": string,
      "styleName": string,                 // short market style label, e.g. "Bold & Easy Coloring"
      "category": string,                  // one of: ${AGENT_CATEGORY_KEYS.join(', ')}
      "themeEn": string,
      "themeKa": string,
      "keywords": string[],                // 3-10 buyer search phrases — ALWAYS an array
      "formats": string[],                 // 1-5 product formats — ALWAYS an array, even for one format
      "priceUsd": {"min": number, "max": number},
      "priceGel": {"min": number, "max": number},   // 1 USD ~ 2.7 GEL
      "bestsellerStructure": string,       // what top listings bundle, e.g. "50 pages, A4 + Letter"
      "tags": string[],                    // exactly 13 Etsy tags, each <= 20 characters, no duplicates
      "sources": string[],                 // from: store, etsy, pinterest, calendar, model
      "confidence": "high" | "medium" | "low",
      "why": string
    }
  ],
  "styles": [{"name": string, "description": string}],            // 3-10 styles you used
  "priceRanges": [{"format": string, "usd": {"min": number, "max": number}, "gel": {"min": number, "max": number}}]
}
Example of ONE trend item:
${JSON.stringify(EXAMPLE_TREND)}`;

function compactSignals(s: RawSignals): string {
  return JSON.stringify({
    ...(s.performanceFeedback?.length ? { performanceFeedback: s.performanceFeedback } : {}),
    day: s.day,
    sourceStatus: s.sourceStatus,
    store: s.store,
    etsy: s.etsy.map((k) => ({ ...k, topTags: k.topTags.slice(0, 15) })),
    pinterest: s.pinterest.slice(0, 40),
    calendar: s.calendar.slice(0, 15),
    ourCategories: AGENT_CATEGORY_KEYS.map((k) => `${k}: ${AGENT_CATEGORIES[k].labelEn}`),
  });
}

// A 400 while json_schema was requested = the deployment / api-version does
// not accept structured outputs (or this schema): retry with plain JSON mode.
const schemaRejected = (err: unknown) => err instanceof GatewayError && err.kind === 'INVALID_REQUEST';

export async function writeDailyBrief(signals: RawSignals, cost: RunCost): Promise<DailyBrief> {
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: BRIEF_SYSTEM_PROMPT },
    { role: 'user', content: `Data:\n${compactSignals(signals)}` },
  ];
  let structured = true;
  let last: ReturnType<typeof normalizeBrief> | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let content: string;
    try {
      const res = await gatewayChat({
        tier: 'main',
        messages,
        jsonMode: true,
        jsonSchema: structured ? { name: 'daily_trend_brief', schema: BRIEF_JSON_SCHEMA } : undefined,
        temperature: 0.7,
        maxOutputTokens: 8000,
        priority: 'background',
        label: 'trend-intel:daily-brief',
      });
      cost.addText(res.usage, 'main');
      content = res.content;
    } catch (err) {
      if (structured && schemaRejected(err)) {
        console.warn('[trend-intel] structured outputs rejected, falling back to JSON mode:', err instanceof Error ? err.message.slice(0, 200) : err);
        structured = false;
        attempt -= 1; // the fallback call is not a repair round
        continue;
      }
      throw err;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = undefined;
    }
    last = normalizeBrief(parsed);
    if (last.dropped) console.warn(`[trend-intel] dropped ${last.dropped} malformed trend item(s): ${last.issues.slice(0, 3).join('; ')}`);
    if (last.brief.trends.length >= 1) return last.brief;
    if (attempt === 1) {
      messages.push({ role: 'assistant', content: content.slice(0, 4000) });
      messages.push({
        role: 'user',
        content: `That answer had no usable trends (${parsed === undefined ? 'not valid JSON' : last.issues.slice(0, 5).join('; ')}). Return the full JSON object again with exactly the shape described, 10-15 trends, every field present, arrays as arrays.`,
      });
    }
  }
  // Still nothing usable: a degraded brief (no throw) — the day keeps its
  // stored source signals and the admin sees a "partial" badge.
  const brief = last?.brief ?? normalizeBrief(undefined).brief;
  return { ...brief, degraded: true };
}
