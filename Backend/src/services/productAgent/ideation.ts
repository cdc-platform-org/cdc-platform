/**
 * Product agent — duplicate-aware ideation (pure functions, no DB, no AI).
 * Exports: NICHES, Niche, FRESH_ANGLES, normalizeTheme, themeTokens, themeSimilarity,
 * isNearDuplicate, seededRng, pickFreshTheme, withFreshAngle, pickRotatingNiche, findNiche.
 *
 * Why this exists: the agent kept proposing the same ideas because "already used" meant an
 * exact string match against the last 40 runs of one category, and an exhausted pool silently
 * fell back to the whole pool again. Here a candidate counts as used when it is a NEAR
 * duplicate (shared meaningful words) of anything in the history — runs, store titles,
 * admin-rejected themes — and an exhausted pool gets a "fresh angle" instead of a repeat.
 * Callers: ./themes.ts (DB history + pools). Tests: ./__tests__/ideation.test.ts.
 */
import type { AgentCategoryKey } from './categories';

export interface Niche {
  key: string;
  labelEn: string;
  labelKa: string;
  // The product-agent category that generates this niche.
  category: AgentCategoryKey;
  // Extra themes only this niche draws from (styles/subjects, never a named artist, brand or character).
  themes: string[];
}

// Rotated by pickRotatingNiche so consecutive "surprise" runs walk across different markets.
export const NICHES: Niche[] = [
  {
    key: 'kids-workbooks',
    labelEn: 'Interactive kids’ activity workbooks',
    labelKa: 'ინტერაქტიული საბავშვო სამუშაო რვეულები',
    category: 'KIDS_WORKSHEETS',
    themes: [
      'maze, dot-to-dot and spot-the-difference activity pages with a space theme',
      'preschool scissor-skills cutting practice with animals',
      'early-reader sight-words tracing pages with a farm theme',
      'logic puzzles and pattern-continuation pages for ages 5–7',
      'kids’ emotions and mindfulness colouring activity pages',
      'Georgian numbers 1–20 tracing and counting pages with fruit',
    ],
  },
  {
    key: 'printable-planners',
    labelEn: 'Printable planners & trackers',
    labelKa: 'დასაბეჭდი პლანერები და ტრეკერები',
    category: 'PLANNERS',
    themes: [
      'ADHD-friendly daily focus planner with time blocks',
      'freelancer income, invoices and client tracker',
      'wedding planning checklist and budget binder',
      'sleep, mood and self-care weekly tracker',
      'meal-prep and macro tracker for beginners',
      'teacher lesson planner with weekly grid and notes',
      'moving-house checklist and room-by-room packing planner',
    ],
  },
  {
    key: 'wall-art-sets',
    labelEn: 'Wall art sets',
    labelKa: 'კედლის პრინტების კომპლექტები',
    category: 'PRINTS',
    themes: [
      'gallery-wall trio of earthy minimalist line-art portraits',
      'scandinavian nursery animals set in muted tones',
      'neutral abstract diptych with textured brush strokes',
      'vintage travel-poster style set of Georgian mountain towns',
      'botanical herb kitchen prints set, soft green and cream',
      'modern coastal triptych in blue and sand',
    ],
  },
  {
    key: 'business-kits',
    labelEn: 'Business Canva / Notion style kits',
    labelKa: 'ბიზნეს კიტები (Canva / Notion სტილი)',
    category: 'BUSINESS_TEMPLATES',
    themes: [
      'social media content calendar and caption planner kit for small shops',
      'freelance client onboarding pack: welcome sheet, questionnaire, invoice',
      'handmade seller packaging inserts: thank-you card, care guide, review request',
      'restaurant table-tent menu and QR-ready promo cards',
      'photographer pricing guide and booking confirmation pack',
      'weekly OKR and project-tracker sheets for tiny teams',
    ],
  },
  {
    key: 'flashcards',
    labelEn: 'Educational flashcards',
    labelKa: 'საგანმანათლებლო ბარათები (ფლეშქარდები)',
    category: 'EXAM_PREP',
    themes: [
      'English phrasal verbs flashcards with example sentences and a self-test',
      'English-Georgian everyday vocabulary flashcards: kitchen, travel, work',
      'multiplication tables 1–12 flashcards with a progress chart',
      'world capitals and flags flashcards for kids with a quiz',
      'basic first-aid and safety flashcards for children',
      'German A1 core words flashcards with pronunciation hints',
    ],
  },
  {
    key: 'seasonal-bundles',
    labelEn: 'Seasonal & holiday bundles',
    labelKa: 'სეზონური და სადღესასწაულო ბანდლები',
    category: 'INVITATIONS',
    themes: [
      'Christmas gift tags, cards and advent countdown printable bundle',
      'Easter (აღდგომა) egg-hunt invitation and table decor printables',
      'Valentine’s day cards and gift-tag bundle in watercolour hearts',
      'back-to-school labels, certificates and welcome cards bundle',
      'Halloween party invitation and treat-bag topper bundle, friendly not scary',
      'summer garden party invitation set with citrus watercolour',
    ],
  },
  {
    key: 'stickers-crafts',
    labelEn: 'Stickers & craft downloads',
    labelKa: 'სტიკერები და ხელნაკეთობის ფაილები',
    category: 'STICKER_SHEET',
    themes: [
      'teacher reward stickers: stars, thumbs-up, well-done badges',
      'bullet-journal habit icons sticker sheet in a pastel palette',
      'cute garden-animals planner stickers',
      'mountain-hiking trail stickers and badges',
      'bakery and coffee-shop themed die-cut stickers',
    ],
  },
  {
    key: 'sewing-patterns',
    labelEn: 'Printable sewing patterns',
    labelKa: 'საბეჭდი საკერავი თარგები',
    category: 'SEWING_PATTERN',
    themes: [
      'kids’ basic t-shirt pattern, sizes 0–11 years, relaxed fit',
      'toddler zip-up hoodie pattern with kangaroo pocket, sizes 1–8 years',
      'girls’ twirl skirt with elastic waist pattern, sizes 2–12 years',
      'women’s A-line midi skirt pattern, sizes XS–3XL',
      'unisex adult t-shirt pattern with raglan option, sizes XS–3XL',
      'kids’ summer sundress pattern with shoulder ties, sizes 1–10 years',
      'baby romper with snap crotch pattern, sizes 0–24 months',
      'simple tote bag and pouch pattern set, one size',
      'kids’ quilted vest pattern with welt pockets, sizes 2–12 years',
      'elastic-waist trousers pattern for kids and adults, sizes 0–11 years',
      'summer shorts pattern with pockets, sizes XS–3XL',
      'chef’s bib apron pattern with patch pocket, one size range',
      'reversible bucket hat pattern, sizes 1–11 years',
      'button-up shirt pattern with collar stand, sizes XS–3XL',
    ],
  },
];

export function findNiche(key: string | undefined): Niche | undefined {
  return key ? NICHES.find((n) => n.key === key) : undefined;
}

// Applied when a pool is exhausted or the admin presses "Surprise me": the same subject gets a new
// look, audience or season, so the output is novel instead of a repeat of an older product.
export const FRESH_ANGLES: string[] = [
  'in a limited earthy palette of terracotta, olive and cream',
  'for a Georgian family audience, with local motifs',
  'in a bold retro-70s colour story',
  'as a calm minimalist monochrome set',
  'in a playful hand-drawn style',
  'with a winter holiday mood',
  'with a spring blossom mood',
  'in a summer coastal mood',
  'with an autumn harvest mood',
  'designed for gifting, with a premium feel',
  'in a Scandinavian clean-line style',
  'with a vintage paper-and-ink look',
  'aimed at beginners, simple and friendly',
  'in a dark-academia palette of deep green and burgundy',
  'in a soft pastel gradient style',
];

const STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'for', 'with', 'to', 'by', 'at', 'from', 'as', 'is', 'are',
  'set', 'pack', 'bundle', 'kit', 'printable', 'printables', 'digital', 'download', 'template', 'templates',
  'style', 'modern', 'simple', 'classic', 'cute', 'pages', 'page', 'sheet', 'sheets', 'sizes', 'size',
]);

function stem(word: string): string {
  let w = word;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

/** Lower-cased, punctuation-free, stop-word-free, lightly stemmed — the comparison form of a theme/title. */
export function normalizeTheme(text: string): string {
  return [...themeTokens(text)].sort().join(' ');
}

export function themeTokens(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
  return new Set(words);
}

/** 0–1: how much two themes overlap. Max of Jaccard and (damped) containment, so a short idea inside a long title still matches. */
export function themeSimilarity(a: string, b: string): number {
  const ta = themeTokens(a);
  const tb = themeTokens(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  const jaccard = shared / (ta.size + tb.size - shared);
  const containment = Math.min(ta.size, tb.size) >= 3 ? shared / Math.min(ta.size, tb.size) : 0;
  return Math.max(jaccard, containment * 0.9);
}

export const DUPLICATE_THRESHOLD = 0.6;

export function isNearDuplicate(candidate: string, history: readonly string[], threshold = DUPLICATE_THRESHOLD): boolean {
  const norm = normalizeTheme(candidate);
  if (!norm) return false;
  return history.some((h) => normalizeTheme(h) === norm || themeSimilarity(candidate, h) >= threshold);
}

/** Deterministic PRNG (mulberry32) for a reproducible "seed"; no seed = Math.random. */
export function seededRng(seed?: string | number | null): () => number {
  if (seed === undefined || seed === null || seed === '') return Math.random;
  let h = 1779033703 ^ String(seed).length;
  for (const ch of String(seed)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

/** Appends a fresh angle that keeps the idea out of the history; returns the base theme if no angle helps. */
export function withFreshAngle(theme: string, history: readonly string[], rng: () => number = Math.random): string {
  const start = Math.floor(rng() * FRESH_ANGLES.length);
  for (let i = 0; i < FRESH_ANGLES.length; i++) {
    const candidate = `${theme}, ${FRESH_ANGLES[(start + i) % FRESH_ANGLES.length]}`;
    if (!isNearDuplicate(candidate, history, 0.85)) return candidate;
  }
  return `${theme}, ${FRESH_ANGLES[start]}`;
}

export interface FreshPick {
  theme: string;
  // true when every candidate was a duplicate and a fresh angle had to be added.
  angled: boolean;
}

/**
 * Picks one candidate that is not a near-duplicate of the history. With none left, takes a random
 * candidate and gives it a fresh angle (never the silent "reuse the whole pool" fallback).
 */
export function pickFreshTheme(candidates: readonly string[], history: readonly string[], rng: () => number = Math.random): FreshPick {
  const unique = [...new Set(candidates.map((c) => c.trim()).filter(Boolean))];
  if (!unique.length) throw new Error('pickFreshTheme needs at least one candidate.');
  const fresh = unique.filter((c) => !isNearDuplicate(c, history));
  if (fresh.length) return { theme: pick(fresh, rng), angled: false };
  return { theme: withFreshAngle(pick(unique, rng), history, rng), angled: true };
}

/**
 * Rotation across markets: the niche whose category was used least recently (never used first),
 * ties broken by the rng. `recentCategories` is newest-first.
 */
export function pickRotatingNiche(recentCategories: readonly string[], rng: () => number = Math.random, niches: readonly Niche[] = NICHES): Niche {
  const age = (n: Niche) => {
    const i = recentCategories.indexOf(n.category);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const oldest = Math.max(...niches.map(age));
  return pick(niches.filter((n) => age(n) === oldest), rng);
}
