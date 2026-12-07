// "Professions the market asks for": the shape the page keeps of what GET /api/market-professions returns (Backend routes/marketProfessions.ts,
// written by the market-intelligence agent, published by an admin). The answer is treated as untrusted data: only well-formed rows survive, text
// is trimmed and length-capped, and each category is capped, so a bad row can never break or flood the page. Text is always rendered as plain
// React text, never as HTML. The block itself: components/market/MarketProfessions.tsx; the click (goal field + diagnostic) lives in its callers.

export type MarketKind = 'TRENDING' | 'FUTURE';

export interface MarketProfession {
  slug: string;
  kind: MarketKind;
  title: string;
  shortSummary: string;
  /** Beginner explanations ("what it means" / "what they really do"); empty until the agent's list carries them, the card then falls back to the summary. */
  whatItMeans?: string;
  whatTheyDo?: string;
  /** Key skills the Lego syllabus builder can start from (not shown on the cards yet). */
  syllabusSeedTags: string[];
}

export const MAX_PER_KIND = 8;
const MAX_TITLE = 80;
const MAX_SUMMARY = 320;
const MAX_EXPLAIN = 900;
const MAX_SLUG = 64;
const MAX_TAGS = 10;
const MAX_TAG = 40;

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export function normalizeMarketProfessions(raw: unknown): MarketProfession[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const perKind: Record<MarketKind, number> = { TRENDING: 0, FUTURE: 0 };
  const out: MarketProfession[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const kind = row.kind === 'TRENDING' || row.kind === 'FUTURE' ? row.kind : null;
    const slug = text(row.slug, MAX_SLUG);
    const title = text(row.title, MAX_TITLE);
    if (!kind || !slug || !title || seen.has(slug) || perKind[kind] >= MAX_PER_KIND) continue;
    seen.add(slug);
    perKind[kind] += 1;
    const tags = Array.isArray(row.syllabusSeedTags)
      ? row.syllabusSeedTags.map((t) => text(t, MAX_TAG)).filter(Boolean).slice(0, MAX_TAGS)
      : [];
    out.push({ slug, kind, title, shortSummary: text(row.shortSummary, MAX_SUMMARY),
      whatItMeans: text(row.whatItMeans, MAX_EXPLAIN), whatTheyDo: text(row.whatTheyDo || row.detailedExplanation, MAX_EXPLAIN), syllabusSeedTags: tags });
  }
  return out;
}

export function splitByKind(list: MarketProfession[]): { trending: MarketProfession[]; future: MarketProfession[] } {
  return { trending: list.filter((p) => p.kind === 'TRENDING'), future: list.filter((p) => p.kind === 'FUTURE') };
}
