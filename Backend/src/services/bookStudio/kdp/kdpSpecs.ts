/**
 * Book Studio — Amazon KDP paperback geometry (pure functions, no I/O).
 * Exports: INCH_TO_PT, KDP_BLEED_IN, KDP_TRIMS, TrimPreset, PaperType, PAPER_THICKNESS_IN, GutterTier,
 * KDP_GUTTER_TIERS, KDP_MIN_PAGES, KDP_MAX_PAGES, SPINE_TEXT_MIN_PAGES, BARCODE_ZONE_IN, normalizePageCount,
 * gutterForPageCount, interiorPageSize, minOuterMargin, spineWidth, coverDimensions, spineTextAllowed,
 * barcodeZone, stabilizePageCount.
 *
 * Single source of truth for every KDP number (docs/plans/AI_BOOK_AUTHOR_AGENT.md §7). Each constant that the
 * plan marks "(verify)" carries a VERIFY note: re-check against KDP's current published specs and its cover
 * template calculator in Milestone M1 before relying on it for a real upload. Hardcover cases have a different
 * geometry and are deliberately NOT modelled here (plan §7.2, milestone M6).
 * The Typst templates and the PDF preflight read these numbers; nothing else may hard-code them.
 */

export const INCH_TO_PT = 72;
/** KDP bleed: 0.125 in beyond trim on every bled edge. */
export const KDP_BLEED_IN = 0.125;

export type TrimPreset = '5.5x8.5' | '6x9' | '8.5x8.5' | '8.5x11';

export const KDP_TRIMS: Readonly<Record<TrimPreset, { widthIn: number; heightIn: number }>> = {
  '5.5x8.5': { widthIn: 5.5, heightIn: 8.5 },
  '6x9': { widthIn: 6, heightIn: 9 },
  '8.5x8.5': { widthIn: 8.5, heightIn: 8.5 },
  '8.5x11': { widthIn: 8.5, heightIn: 11 },
};

export type PaperType = 'white' | 'cream' | 'premiumColor';

// Inches per page (one sheet = two pages). VERIFY: KDP's published paper thickness values.
export const PAPER_THICKNESS_IN: Readonly<Record<PaperType, number>> = {
  white: 0.002252,
  cream: 0.0025,
  premiumColor: 0.002347,
};

export interface GutterTier {
  minPages: number;
  maxPages: number;
  insideIn: number;
}

// VERIFY: the brief lists the first three tiers; 501–700 and 701–828 are KDP's published values for very long books
// (the 701+ tier needs 0.875 in — found by the A0 correctness review).
export const KDP_GUTTER_TIERS: readonly GutterTier[] = [
  { minPages: 24, maxPages: 150, insideIn: 0.375 },
  { minPages: 151, maxPages: 300, insideIn: 0.5 },
  { minPages: 301, maxPages: 500, insideIn: 0.625 },
  { minPages: 501, maxPages: 700, insideIn: 0.75 },
  { minPages: 701, maxPages: 828, insideIn: 0.875 },
];

// VERIFY: paperback page-count limits.
export const KDP_MIN_PAGES = 24;
export const KDP_MAX_PAGES = 828;
// VERIFY: black ink on cream paper tops out lower than white / colour.
const KDP_MAX_PAGES_BY_PAPER: Readonly<Record<PaperType, number>> = { white: 828, cream: 776, premiumColor: 828 };
export function maxPagesFor(paper: PaperType): number {
  return KDP_MAX_PAGES_BY_PAPER[paper];
}
// VERIFY: KDP prints spine text only on books of 79+ pages; below that the spine stays plain.
export const SPINE_TEXT_MIN_PAGES = 79;

// VERIFY: size and clearance of the clear area KDP reserves for its ISBN barcode label (back cover, bottom right).
export const BARCODE_ZONE_IN = { widthIn: 2, heightIn: 1.2, clearanceIn: 0.25 } as const;

const round = (n: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/** KDP prints whole sheets, so the interior page count is rounded up to an even number. */
export function normalizePageCount(pages: number): number {
  if (!Number.isFinite(pages) || pages < 1) throw new RangeError('page count must be a positive number');
  const whole = Math.ceil(pages);
  return whole % 2 === 0 ? whole : whole + 1;
}

export function gutterForPageCount(pages: number): number {
  const count = normalizePageCount(pages);
  if (count < KDP_MIN_PAGES) throw new RangeError(`KDP paperbacks need at least ${KDP_MIN_PAGES} pages (got ${count})`);
  if (count > KDP_MAX_PAGES) throw new RangeError(`KDP paperbacks allow at most ${KDP_MAX_PAGES} pages (got ${count})`);
  const tier = KDP_GUTTER_TIERS.find((t) => count >= t.minPages && count <= t.maxPages);
  if (!tier) throw new RangeError(`no gutter tier for ${count} pages`);
  return tier.insideIn;
}

/** Page (MediaBox) size in inches: trim, plus 0.125 in top/bottom/outside when the interior bleeds. */
export function interiorPageSize(trim: TrimPreset, bleed: boolean): { widthIn: number; heightIn: number } {
  const { widthIn, heightIn } = KDP_TRIMS[trim];
  if (!bleed) return { widthIn, heightIn };
  // Outside edge only (the gutter side never bleeds) → +0.125 wide; top and bottom → +0.25 tall.
  return { widthIn: round(widthIn + KDP_BLEED_IN, 4), heightIn: round(heightIn + 2 * KDP_BLEED_IN, 4) };
}

/** Minimum outside/top/bottom margin: 0.25 in, or 0.375 in when the interior has bleed. VERIFY. */
export function minOuterMargin(bleed: boolean): number {
  return bleed ? 0.375 : 0.25;
}

/** Spine width in inches for the final page count and paper. */
export function spineWidth(pages: number, paper: PaperType): number {
  return round(normalizePageCount(pages) * PAPER_THICKNESS_IN[paper], 4);
}

export interface CoverDimensions {
  spineIn: number;
  /** Full wrap incl. 0.125 in bleed on all four sides. */
  widthIn: number;
  heightIn: number;
  /** Trim-box offset from the left/bottom of the PDF (= the bleed). */
  bleedIn: number;
  backTrimWidthIn: number;
  frontTrimWidthIn: number;
  trimHeightIn: number;
}

export function coverDimensions(trim: TrimPreset, pages: number, paper: PaperType): CoverDimensions {
  const { widthIn, heightIn } = KDP_TRIMS[trim];
  const spineIn = spineWidth(pages, paper);
  return {
    spineIn,
    widthIn: round(2 * KDP_BLEED_IN + 2 * widthIn + spineIn, 4),
    heightIn: round(2 * KDP_BLEED_IN + heightIn, 4),
    bleedIn: KDP_BLEED_IN,
    backTrimWidthIn: widthIn,
    frontTrimWidthIn: widthIn,
    trimHeightIn: heightIn,
  };
}

export function spineTextAllowed(pages: number): boolean {
  return normalizePageCount(pages) >= SPINE_TEXT_MIN_PAGES;
}

export interface Rect {
  /** Origin = bottom-left corner of the full-wrap PDF, inches. */
  xIn: number;
  yIn: number;
  widthIn: number;
  heightIn: number;
}

/** The clear 2 × 1.2 in rectangle at the bottom-right of the BACK cover (the side that touches the spine). */
export function barcodeZone(trim: TrimPreset): Rect {
  const { widthIn } = KDP_TRIMS[trim];
  const { widthIn: w, heightIn: h, clearanceIn } = BARCODE_ZONE_IN;
  return {
    xIn: round(KDP_BLEED_IN + widthIn - clearanceIn - w, 4),
    yIn: round(KDP_BLEED_IN + clearanceIn, 4),
    widthIn: w,
    heightIn: h,
  };
}

/**
 * The gutter tier depends on the final page count and the page count depends on the gutter (a wider gutter
 * pushes text onto more pages), so typesetting is repeated until the gutter used is at least what the produced
 * page count requires. A gutter WIDER than the tier needs is valid (a book on a tier boundary that shrinks again
 * keeps the wider gutter instead of oscillating). Throws if it does not settle within `maxIterations`.
 */
export function stabilizePageCount(
  typeset: (insideIn: number) => number,
  startPages: number,
  maxIterations = 3,
): { pages: number; insideIn: number; iterations: number } {
  let pages = normalizePageCount(Math.max(startPages, KDP_MIN_PAGES));
  for (let i = 1; i <= maxIterations; i += 1) {
    const insideIn = gutterForPageCount(pages);
    const produced = normalizePageCount(Math.max(typeset(insideIn), KDP_MIN_PAGES));
    if (gutterForPageCount(produced) <= insideIn) return { pages: produced, insideIn, iterations: i };
    pages = produced;
  }
  throw new Error(`page count did not stabilise within ${maxIterations} iterations`);
}
