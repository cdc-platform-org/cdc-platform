/**
 * Etsy listing content: English title/description/13 tags (gpt-4o-mini via
 * the AI gateway, trend-brief tags reused), Etsy's character rules, price in
 * the shop currency and the taxonomy node per product category.
 * Exports: sanitizeEtsyTitle, sanitizeEtsyTag, etsyTags, etsyPriceUsd, priceForShop, ETSY_MIN_USD,
 * AI_DISCLOSURE, buildListingText, taxonomyIdFor, __resetTaxonomyCache, ListingText.
 *
 * Etsy rules applied in code (the model is never trusted with them):
 * title ≤ 140 chars, at most one of each % : & ; tags ≤ 13, each ≤ 20 chars,
 * only letters, numbers, spaces, - ' ™ © ®.
 */
import { z } from 'zod';
import { RunCost, writeJson } from '../productAgent/ai';
import { AgentCategoryKey } from '../productAgent/categories';
import { etsyRequest } from './client';
import { pairedPrintCopy } from '../productAgent/formats/printCopy';

export const AI_DISCLOSURE =
  'About this design: created by CDC Studio with the help of AI image tools; every design is selected, checked and finished by our team. Digital download only — no physical item is shipped.';

export function sanitizeEtsyTitle(raw: string): string {
  let t = pairedPrintCopy(raw, Infinity, 'en').replace(/(\d)\s*×\s*(?=\d)/g, '$1 x ').replace(/[^\p{L}\p{N}\s\-'’,.:&()/|!™©®%]/gu, ' ').replace(/\s+/g, ' ').trim();
  for (const ch of ['%', ':', '&']) {
    let seen = false;
    t = t.replace(new RegExp(`\\${ch}`, 'g'), () => (seen ? ' ' : ((seen = true), ch)));
  }
  t = t.replace(/\s+/g, ' ').trim();
  if (t.length <= 140) return t;
  const cut = t.slice(0, 140);
  return pairedPrintCopy(t, Math.max(cut.lastIndexOf(' '), 100), 'en').trim();
}

export function sanitizeEtsyTag(raw: string): string {
  // Tags are search phrases (≤ 20 chars): no cm pairing here, it would push
  // a size tag over the limit and drop it.
  return raw.replace(/(\d)\s*×\s*(?=\d)/g, '$1 x ').replace(/[^\p{L}\p{N}\s\-'™©®]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** ≤ 13 unique tags, each 1–20 chars after sanitizing; earlier lists win. */
export function etsyTags(...lists: string[][]): string[] {
  const out: string[] = [];
  for (const raw of lists.flat()) {
    const t = sanitizeEtsyTag(raw);
    if (t.length >= 2 && t.length <= 20 && !out.includes(t)) out.push(t);
    if (out.length === 13) break;
  }
  return out;
}

// ---- Price -------------------------------------------------------------
// Root cause of the 0.37 / 3.33 USD drafts (2026-11-24): the price was the
// CDC store price in GEL x 0.37 with a 0.20 floor, so a 1 ₾ store price
// became $0.37 and 9 ₾ became $3.33. Etsy prices are now set in USD from the
// trend brief's suggested range (midpoint) or a per-category default, never
// below $2.99, then converted to the shop currency.
export const ETSY_MIN_USD = 2.99;
const CATEGORY_USD: Record<string, number> = {
  PRINTS: 7.99,
  COLORING_BOOK: 5.99,
  KIDS_WORKSHEETS: 3.99,
  PLANNERS: 5.99,
  CV_TEMPLATES: 6.99,
  BUSINESS_TEMPLATES: 6.99,
  VECTOR_LOGOS: 7.99,
  INVITATIONS: 4.99,
  EXAM_PREP: 4.99,
  TSHIRT_PNG: 3.99,
  MUG_WRAP: 3.99,
  TOTE_PNG: 3.99,
  STICKER_SHEET: 3.99,
  SEWING_PATTERN: 6.99,
};
const USD_TO: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, CAD: 1.38, AUD: 1.53 };
const GEL_TO_USD = 0.37;

/** "x.99" pricing, at least the floor. */
const charm = (v: number, floor: number) => Math.max(floor, Math.ceil(Math.max(v, floor) - 0.001) - 0.01);

export function etsyPriceUsd(input: { category: string; priceTetri: number; trendUsd?: { min: number; max: number } | null }): number {
  const fromTrend = input.trendUsd && input.trendUsd.max > 0 ? (input.trendUsd.min + input.trendUsd.max) / 2 : 0;
  const fromStore = (input.priceTetri / 100) * GEL_TO_USD;
  const base = fromTrend || Math.max(CATEGORY_USD[input.category] ?? 4.99, fromStore);
  return Math.round(charm(base, ETSY_MIN_USD) * 100) / 100;
}

export function priceForShop(usd: number, currency: string | null): { amount: number; currency: string } {
  const cur = (currency || 'USD').toUpperCase();
  const rate = Number(process.env[`ETSY_USD_TO_${cur}`]) || USD_TO[cur] || 1;
  const floor = Math.round(ETSY_MIN_USD * rate * 100) / 100;
  return { amount: Math.round(charm(usd * rate, floor) * 100) / 100, currency: cur };
}

const textSchema = z.object({
  title: z.string().min(10).max(300),
  description: z.string().min(80).max(6000),
  tags: z.preprocess((v) => (typeof v === 'string' ? v.split(',') : v), z.array(z.string()).max(30)),
});

export interface ListingText {
  title: string;
  description: string;
  tags: string[];
}

export async function buildListingText(
  p: { titleEn: string | null; title: string; descriptionEn: string | null; description: string; category: string },
  trendTags: string[],
  cost: RunCost
): Promise<ListingText> {
  const res = await writeJson(
    cost,
    `You write Etsy listings for CDC Studio's digital downloads (printables, coloring books, POD design files). English only.
Title: up to 140 characters, buyer search phrases first, natural (no keyword stuffing), no emojis, no ALL CAPS.
Description: 4-8 short paragraphs or bullet lines — what it is, what files/sizes are included, how to use/print, that it is a DIGITAL DOWNLOAD (no physical item), personal-use licence. Plain text, no emojis, no markdown headings, no prices, no links.
Tags: 13 Etsy search tags, each at most 20 characters, no duplicates.
Keep physical measurements in the description. For each inch size in the product facts, give the inch and centimetre values together, preserving both axes and converting with 1 in = 2.54 cm when needed. Do not infer print sizes from pixels, ratios or search tags. Omit dimensions from short fields if the full pair will not fit.
Return JSON {"title": string, "description": string, "tags": string[]}.`,
    JSON.stringify({ title: p.titleEn || p.title, description: (p.descriptionEn || p.description).slice(0, 3000), category: p.category, suggestedTags: trendTags.slice(0, 13) }),
    textSchema,
    { tier: 'mini', priority: 'pipeline', label: 'etsy:listing-text' }
  );
  return {
    title: sanitizeEtsyTitle(res.title),
    description: `${pairedPrintCopy(res.description.trim(), 6000 - AI_DISCLOSURE.length - 2, 'en')}\n\n${AI_DISCLOSURE}`,
    tags: etsyTags(trendTags, res.tags as string[]),
  };
}

// Etsy seller taxonomy: candidate node names per category, most specific
// first; resolved against getSellerTaxonomyNodes (cached for the process).
const TAXONOMY_NAMES: Record<AgentCategoryKey, string[]> = {
  PRINTS: ['Digital Prints', 'Prints'],
  KIDS_WORKSHEETS: ['Coloring Books', 'Worksheets', 'Digital Prints'],
  COLORING_BOOK: ['Coloring Books', 'Digital Prints'],
  PLANNERS: ['Calendars & Planners', 'Planners', 'Digital Prints'],
  CV_TEMPLATES: ['Templates', 'Digital Prints'],
  BUSINESS_TEMPLATES: ['Templates', 'Digital Prints'],
  VECTOR_LOGOS: ['Templates', 'Clip Art & Image Files', 'Digital Prints'],
  INVITATIONS: ['Invitations', 'Invitations & Announcements', 'Digital Prints'],
  EXAM_PREP: ['Templates', 'Digital Prints'],
  TSHIRT_PNG: ['Clip Art & Image Files', 'Digital Prints'],
  MUG_WRAP: ['Clip Art & Image Files', 'Digital Prints'],
  TOTE_PNG: ['Clip Art & Image Files', 'Digital Prints'],
  STICKER_SHEET: ['Stickers', 'Clip Art & Image Files', 'Digital Prints'],
  SEWING_PATTERN: ['Sewing Patterns', 'Patterns & Blueprints', 'Templates', 'Digital Prints'],
};

interface TaxNode {
  id: number;
  name: string;
  children?: TaxNode[];
}
let taxonomyIndex: Map<string, number> | null = null;

export function __resetTaxonomyCache(): void {
  taxonomyIndex = null;
}

export async function taxonomyIdFor(category: string, fetchImpl?: typeof fetch): Promise<number> {
  const fixed = Number(process.env[`ETSY_TAXONOMY_${category}`] || '');
  if (fixed > 0) return fixed;
  if (!taxonomyIndex) {
    const res = await etsyRequest<{ results: TaxNode[] }>('GET', '/seller-taxonomy/nodes', { fetchImpl });
    const idx = new Map<string, number>();
    const walk = (nodes: TaxNode[]) => nodes.forEach((n) => (idx.has(n.name.toLowerCase()) || idx.set(n.name.toLowerCase(), n.id), walk(n.children ?? [])));
    walk(res.results ?? []);
    taxonomyIndex = idx;
  }
  for (const name of TAXONOMY_NAMES[category as AgentCategoryKey] ?? ['Digital Prints']) {
    const id = taxonomyIndex.get(name.toLowerCase());
    if (id) return id;
  }
  const fallback = Number(process.env.ETSY_DEFAULT_TAXONOMY_ID || '');
  if (fallback > 0) return fallback;
  throw new Error(`No Etsy taxonomy node found for ${category}; set ETSY_TAXONOMY_${category}.`);
}
