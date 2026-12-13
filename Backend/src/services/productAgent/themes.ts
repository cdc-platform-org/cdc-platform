/**
 * Product agent — theme pools and the "what to make next" context.
 * Exports: THEME_POOLS, pickThemeContext, ThemeContext, ThemeOverride, themeNotes.
 *
 * Pools hold evergreen, broadly popular themes for each category (styles
 * and subjects only — never a named artist, brand or character). Each run
 * draws a theme not used recently and also passes the category's
 * best-selling and recent titles to the AI, so output leans toward what
 * sells here and does not repeat itself.
 */
import { prisma } from '../../lib/prisma';
import { AgentCategoryKey, storeCategoryValues } from './categories';
import { getThemeOutcomes, TrendTheme } from './trends';
import { getLatestBrief } from '../trendIntel';
import { performanceFeedback } from '../cmo/analytics';
import { findNiche, isNearDuplicate, pickFreshTheme, seededRng, withFreshAngle, NICHES } from './ideation';

export const THEME_POOLS: Record<AgentCategoryKey, string[]> = {
  PRINTS: [
    'impasto oil-painting florals in vivid colours',
    'boho abstract arches and suns in terracotta, sand and sage',
    'mid-century modern abstract landscape with layered hills',
    'vintage botanical study of wildflowers on aged paper',
    'japandi ink-wash mountains and mist, minimal',
    'soft coastal watercolour seascapes and dunes',
    'neutral abstract textured shapes in beige and black',
    'retro 70s groovy flowers in warm tones',
    'watercolour nursery animals (bear, rabbit, fox) in pastel tones',
    'Tbilisi old-town balconies and rooftops in warm watercolour',
    'Georgian vineyards and the Caucasus at golden hour, modern illustration',
    'celestial moon phases and stars, boho gold and navy',
    'tropical leaves and monstera, modern botanical',
    'kitchen art: fruits and lemons, bright Mediterranean illustration',
    'moody still life with dark background, classical painting feel',
    'fine-line black and white architecture sketches',
    'pastel abstract colour-field washes',
    'cut-paper organic shapes in bold primary colours',
  ],
  KIDS_WORKSHEETS: [
    'Georgian alphabet coloring and tracing (letters ა–ე with animals)',
    'counting 1–10 with farm animals',
    'coloring pages: forest animals',
    'coloring pages: under the sea',
    'coloring pages: dinosaurs',
    'Georgian alphabet tracing (letters ვ–ლ)',
    'shapes and colours for preschoolers',
    'seasons and weather coloring pages',
  ],
  PLANNERS: [
    'weekly planner + habit tracker, minimal neutral',
    'monthly budget planner and expense tracker',
    'student study planner and exam countdown',
    'daily planner with priorities and gratitude',
    'fitness and water-intake tracker',
    'meal planner with grocery list',
    'reading log and book tracker',
    'small business monthly planner (orders, income, content)',
  ],
  CV_TEMPLATES: [
    'modern minimal CV with a sidebar, navy accent',
    'clean one-page CV for a first job / graduate',
    'creative CV with a photo, teal accent',
    'classic professional CV, serif headings',
    'IT / developer CV with skills bars',
    'two-colour CV for marketing and sales roles',
  ],
  BUSINESS_TEMPLATES: [
    'beauty salon price list and promo flyer',
    'café menu (A4) with daily specials',
    'small online shop: thank-you card and discount coupon',
    'coffee shop loyalty card and business card',
    'real estate listing flyer',
    'fitness studio class timetable',
    'bakery price list and gift voucher',
  ],
  INVITATIONS: [
    'children’s birthday party invitation with balloons',
    'elegant wedding invitation with eucalyptus greenery',
    'baby shower invitation in pastel watercolour',
    'christening (ნათლობა) invitation, gentle and classic',
    'New Year party invitation, gold and navy',
    'graduation party invitation',
    'save-the-date card with floral corners',
  ],
  VECTOR_LOGOS: [
    'geometric identity for a fictional digital design studio, interlocking rounded forms',
    'minimal logo for a fictional software startup, modular geometric symbol',
    'botanical identity for a fictional wellness studio, overlapping elliptical petals',
    'architectural logo for a fictional interiors practice, balanced lines and arches',
    'playful identity for a fictional creative workshop, rhythmic circles and bars',
    'modern logo for a fictional coffee roaster, warm geometric emblem',
    'abstract growth symbol for a fictional career coaching studio',
    'circular identity for a fictional photography studio, elegant negative space',
  ],
  TSHIRT_PNG: [
    'retro sunset mountains badge, 70s colours',
    'minimal line-art wildflowers bouquet',
    'cute coffee cup character with a motivational vibe (no text)',
    'vintage botanical mushroom illustration',
    'Caucasus mountains and stars, outdoor adventure emblem',
    'bold abstract sun and waves, boho',
  ],
  MUG_WRAP: [
    'watercolour lemons and leaves seamless wrap',
    'cozy winter cabin and pine forest panorama',
    'pastel wildflower meadow panorama',
    'Tbilisi old-town rooftops panorama in warm watercolour',
    'coffee beans and botanical line art pattern',
  ],
  TOTE_PNG: [
    'minimal line-art woman face with flowers',
    'vintage bicycle with a flower basket',
    'boho rainbow and sun, earthy palette',
    'farmers market vegetables illustration',
    'retro vinyl record and plants',
  ],
  STICKER_SHEET: [
    'cozy autumn stickers: leaves, pumpkins, mugs, candles',
    'kawaii food stickers',
    'planner stickers: icons for study, fitness, water, sleep',
    'botanical stickers: houseplants in pots',
    'Georgian culture stickers: churchkhela, khachapuri, grapes, qvevri',
    'space adventure stickers for kids',
  ],
  COLORING_BOOK: [
    'bold and easy cozy house scenes for adults',
    'cute animals in everyday life for kids',
    'mandala and floral patterns for relaxation',
    'Christmas and winter wonderland scenes',
    'ocean creatures and underwater scenes for kids',
    'Georgian folk motifs and landscapes',
  ],
  EXAM_PREP: [
    'English vocabulary B1: 100 essential words with a practice quiz',
    'English grammar: present tenses cheat sheet with exercises',
    'Mathematics: percentages and proportions practice sheet with answers',
    'English irregular verbs list with a self-test',
    'Job interview preparation: common questions and answer frameworks',
    'Excel basics cheat sheet with practice tasks',
  ],
  // Shared with the niche list (ideation.ts) so the niche selector and the pool never drift apart.
  SEWING_PATTERN: NICHES.find((n) => n.key === 'sewing-patterns')?.themes ?? [],
};

export interface ThemeContext {
  theme: string;
  styleNotes?: string;
  bestSellers: string[];
  recentTitles: string[];
  // What the agent learned from earlier products: what sold / was approved
  // and what the admin rejected and why.
  lessons: string[];
  // Themes of recent runs, so the prompt can say "do not repeat these ideas" (titles alone miss the idea behind them).
  recentThemes?: string[];
}

// What the admin can steer per run: a niche (market) to draw from and a seed / "surprise me" for a reproducible fresh angle.
export interface IdeationOptions {
  niche?: string;
  seed?: string | number;
  surprise?: boolean;
}

// Weighted random pick: earlier (better-ranked) entries are likelier.
function pickWeighted<T>(items: T[], rng: () => number = Math.random): T {
  const weights = items.map((_, i) => items.length - i);
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[0];
}

const BRIEF_MAX_AGE_MS = 21 * 86_400_000;

// A theme chosen by the caller (the studio pipeline's command) instead of
// the brief/pool pick. Best sellers, recent titles and lessons are still
// gathered so the product stays informed by what sells here.
export interface ThemeOverride {
  theme: string;
  styleNotes?: string;
}

export async function pickThemeContext(category: AgentCategoryKey, override?: ThemeOverride, ideation: IdeationOptions = {}): Promise<ThemeContext> {
  const storeCategory = { in: storeCategoryValues(category) };
  const [recentRuns, bestSellers, recentProducts, brief, outcomes, daily] = await Promise.all([
    prisma.productAgentRun.findMany({ where: { category }, orderBy: { startedAt: 'desc' }, take: 200, select: { theme: true } }),
    prisma.digitalProduct.findMany({
      where: { category: storeCategory, status: 'APPROVED', salesCount: { gt: 0 } },
      orderBy: { salesCount: 'desc' },
      take: 5,
      select: { titleEn: true, title: true },
    }),
    // Every store title of the category (not only the newest 30): the duplicate check must see the whole catalogue.
    prisma.digitalProduct.findMany({ where: { category: storeCategory }, orderBy: { createdAt: 'desc' }, take: 300, select: { titleEn: true, title: true } }),
    prisma.productAgentTrendBrief.findFirst({ where: { category }, orderBy: { createdAt: 'desc' } }),
    getThemeOutcomes(category),
    // Today's cross-source brief (trendIntel/) — ranked trends with styles,
    // keywords and bestseller structure. Failure must never stop a run.
    getLatestBrief().catch(() => null),
  ]);
  const runThemes = recentRuns.map((r) => r.theme).filter((t): t is string => !!t);
  const rejectedThemes = outcomes.filter((o) => o.outcome === 'REJECTED' || o.outcome === 'DELETED').map((o) => o.theme);
  // Everything a new idea must NOT resemble: past runs, the catalogue, and what the admin rejected.
  const history = [...runThemes, ...recentProducts.map((p) => p.titleEn || p.title), ...rejectedThemes];
  const briefThemes = brief && Date.now() - brief.createdAt.getTime() < BRIEF_MAX_AGE_MS ? (brief.themes as unknown as TrendTheme[]) : [];
  const rng = seededRng(ideation.seed);
  const niche = findNiche(ideation.niche);
  const nichePool = niche && niche.category === category ? niche.themes : [];
  const surprise = !!ideation.surprise || (ideation.seed !== undefined && ideation.seed !== '');

  let chosen: { theme: string; styleNotes?: string } | undefined = override ? { theme: override.theme, styleNotes: override.styleNotes } : undefined;
  const fresh = <T extends { theme: string }>(list: T[]) => list.filter((t) => !isNearDuplicate(t.theme, history));
  const freshBrief = fresh(briefThemes);
  const dailyTrends = fresh(
    (daily?.brief.trends ?? [])
      .filter((t) => t.category === category)
      .map((t) => ({ theme: t.themeEn, styleNotes: `${t.styleName}. Top sellers: ${t.bestsellerStructure}. Buyer keywords: ${t.keywords.slice(0, 6).join(', ')}` }))
  );
  // "Surprise me" and a chosen niche skip the trend briefs: they exist to widen the range, not to follow last week's winners.
  if (!chosen && !surprise && !nichePool.length) {
    // Daily data-backed trends first, then the weekly brief, then the pool.
    if (dailyTrends.length && rng() < 0.7) chosen = pickWeighted(dailyTrends, rng);
    else if (freshBrief.length && rng() < 0.85) chosen = pickWeighted(freshBrief, rng);
  }
  if (!chosen) {
    const base = nichePool.length ? nichePool : THEME_POOLS[category];
    const pool = base.filter((t) => !isNearDuplicate(t, rejectedThemes));
    const picked = pickFreshTheme(pool.length ? pool : base, history, rng);
    // A surprise run always gets a new angle, even when the base idea itself is unused.
    chosen = { theme: surprise && !picked.angled ? withFreshAngle(picked.theme, history, rng) : picked.theme };
  }

  const lessons = [
    ...await performanceFeedback(storeCategoryValues(category)[0]).catch(() => []),
    ...outcomes.filter((o) => o.outcome === 'SOLD').slice(0, 5).map((o) => `SOLD${o.sales > 1 ? ` x${o.sales}` : ''}: ${o.title ?? o.theme}`),
    ...outcomes.filter((o) => o.outcome === 'APPROVED').slice(0, 3).map((o) => `approved by admin: ${o.title ?? o.theme}`),
    ...outcomes.filter((o) => o.outcome === 'REJECTED' && o.reason).slice(0, 5).map((o) => `REJECTED (${o.reason}): ${o.title ?? o.theme}`),
    ...outcomes.filter((o) => o.outcome === 'DELETED').slice(0, 3).map((o) => `deleted by admin${o.reason ? ` (${o.reason})` : ''} — avoid similar: ${o.theme}`),
  ];

  return {
    theme: chosen.theme,
    styleNotes: chosen.styleNotes,
    bestSellers: bestSellers.map((p) => p.titleEn || p.title),
    // Only the newest 30 go into the prompt (the full 300 serve the duplicate check above).
    recentTitles: recentProducts.slice(0, 30).map((p) => p.titleEn || p.title),
    lessons,
    recentThemes: [...new Set(runThemes)].slice(0, 25),
  };
}

// The shared "context" paragraph every generator appends to its prompt.
export function themeNotes(t: ThemeContext): string {
  return [
    t.styleNotes ? `Style direction from this week's market brief: ${t.styleNotes}.` : '',
    t.bestSellers.length ? `Store best sellers in this category (lean toward what sells, never copy): ${t.bestSellers.join('; ')}.` : '',
    t.lessons.length ? `Lessons from our earlier products — repeat what worked, avoid what the admin rejected:\n- ${t.lessons.join('\n- ')}` : '',
    `Do not repeat these existing titles: ${t.recentTitles.join('; ') || 'none'}.`,
    t.recentThemes?.length ? `Do not repeat or closely imitate these recent ideas (make something clearly different in subject and style): ${(t.recentThemes ?? []).join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
