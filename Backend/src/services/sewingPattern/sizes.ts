/**
 * Sewing pattern studio — size tables (kids 0–11 years in 15 sizes, women XS–3XL, men S–3XL).
 * Exports: SIZE_TABLES, sizesFor, parseSizeRange, RANGE_INFO.
 *
 * Figures are rounded commercial size-chart values (cm) for sewing patterns; ease is added later by the blocks.
 * The derived measurements (shoulder, neck, arm, back length, ...) use proportional formulas so they always grow
 * with the base measurements (a unit test checks every size is larger than the previous one).
 */
import type { Measurements, SizeDef, SizeRange } from './types';

type Base = [label: string, height: number, chest: number, waist: number, hip: number];

// Kids 0–11 years — the 15-size Tailor.ge standard (months for babies, then years). Heights/chests are rounded
// commercial chart values (cm); every row is larger than the one before (a unit test checks it).
const KIDS: Base[] = [
  ['0/3m', 60, 42, 41, 42],
  ['3/6m', 66, 44, 42, 44],
  ['6/9m', 72, 46, 44, 46],
  ['9/12m', 78, 48, 46, 48],
  ['12/18m', 84, 50, 47, 50],
  ['18/24m', 90, 52, 48, 52],
  ['2y', 92, 53, 49, 53],
  ['3y', 98, 55, 50, 55],
  ['4y', 104, 57, 51, 57],
  ['5y', 110, 59, 52, 59],
  ['6/7y', 120, 62, 53, 62],
  ['7/8y', 128, 65, 55, 66],
  ['8/9y', 134, 68, 57, 70],
  ['9/10y', 140, 71, 59, 74],
  ['10/11y', 146, 75, 61, 78],
];

// Women XS–3XL.
const WOMEN: Base[] = [
  ['XS', 164, 82, 66, 90],
  ['S', 166, 88, 72, 96],
  ['M', 168, 94, 78, 102],
  ['L', 170, 100, 84, 108],
  ['XL', 172, 108, 92, 116],
  ['2XL', 174, 116, 100, 124],
  ['3XL', 176, 124, 108, 132],
];

// Men S–3XL.
const MEN: Base[] = [
  ['S', 174, 92, 80, 94],
  ['M', 177, 98, 86, 100],
  ['L', 180, 104, 92, 106],
  ['XL', 182, 110, 98, 112],
  ['2XL', 184, 116, 105, 118],
  ['3XL', 186, 122, 112, 124],
];

const r1 = (n: number) => Math.round(n * 10) / 10;

function derive(group: SizeDef['group'], sex: SizeDef['sex'], [, height, chest, waist, hip]: Base): Measurements {
  const kid = group === 'kids';
  const men = sex === 'men';
  // Babies have a proportionally large head/trunk: shorter limbs, a longer trunk, a deeper crotch and a wider neck.
  // `t` fades the effect out smoothly (full at birth length, gone by ~110 cm) so every measurement still grows with size.
  const t = kid ? Math.min(1, Math.max(0, (110 - height) / 50)) : 0;
  return {
    height,
    chest,
    waist,
    hip,
    shoulder: r1(kid ? 3.2 + chest * 0.085 : men ? 10.5 + chest * 0.045 : 9.5 + chest * 0.04),
    neck: r1(kid ? 20 + chest * 0.34 + t : men ? 27 + chest * 0.11 : 24 + chest * 0.14),
    armLength: r1(height * (kid ? 0.3 - 0.03 * t : men ? 0.35 : 0.34)),
    backLength: r1(height * (kid ? 0.2 + 0.01 * t : men ? 0.25 : 0.245)),
    crotchDepth: r1(height * (0.15 + 0.01 * t) + 2),
    skirtLength: r1(height * (kid ? 0.2 : 0.32)),
  };
}

function build(group: SizeDef['group'], sex: SizeDef['sex'], rows: Base[]): SizeDef[] {
  return rows.map((b) => ({ label: b[0], group, sex, m: derive(group, sex, b) }));
}

export const SIZE_TABLES: Record<SizeRange, SizeDef[]> = {
  'kids-0-11': build('kids', undefined, KIDS),
  'adult-xs-3xl': build('adult', 'women', WOMEN),
  'men-s-3xl': build('adult', 'men', MEN),
};

/** "0–11 years", "kids", "XS–3XL", "adult" (case/dash tolerant) → a range; anything else → undefined. */
export function parseSizeRange(input: string | undefined): SizeRange | undefined {
  const s = (input ?? '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
  if (!s) return undefined;
  if (s === 'kids-0-11' || s === 'adult-xs-3xl' || s === 'men-s-3xl') return s;
  if (/kid|child|baby|year|0-11|ბავშ/.test(s)) return 'kids-0-11';
  if (/women|female|lady|ladies|ქალ|adult|xs|ზრდასრ/.test(s)) return 'adult-xs-3xl';
  if (/men|male|man|მამაკ|კაც|s-3xl/.test(s)) return 'men-s-3xl';
  if (/3xl/.test(s)) return 'adult-xs-3xl';
  return undefined;
}

/** The size definitions for the labels asked for (all of the range when `labels` is empty), smallest first. */
export function sizesFor(range: SizeRange, labels?: string[]): SizeDef[] {
  const all = SIZE_TABLES[range];
  if (!labels || !labels.length) return all;
  const wanted = new Set(labels);
  const picked = all.filter((s) => wanted.has(s.label));
  return picked.length ? picked : all;
}

/** Display names and size spans of each range (UI, titles, listings). */
export const RANGE_INFO: Record<SizeRange, { en: string; ka: string; span: string; audienceEn: string }> = {
  'kids-0-11': { en: 'Kids (0–11 years)', ka: 'ბავშვები (0–11 წელი)', span: '0–11 years', audienceEn: 'Kids' },
  'adult-xs-3xl': { en: 'Women (XS–3XL)', ka: 'ქალები (XS–3XL)', span: 'XS–3XL', audienceEn: 'Women' },
  'men-s-3xl': { en: 'Men (S–3XL)', ka: 'მამაკაცები (S–3XL)', span: 'S–3XL', audienceEn: 'Men' },
};
