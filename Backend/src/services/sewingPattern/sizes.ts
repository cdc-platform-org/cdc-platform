/**
 * Sewing pattern studio — size tables (kids 0–11 years, adult XS–3XL).
 * Exports: SIZE_TABLES, sizesFor, SizeRange, parseSizeRange, sizeChartRows.
 *
 * Figures are rounded commercial size-chart values (cm) for sewing patterns; ease is added later by the blocks.
 * The derived measurements (shoulder, neck, arm, back length, ...) use proportional formulas so they always grow
 * with the base measurements (a unit test checks every size is larger than the previous one).
 */
import type { Measurements, SizeDef, SizeRange } from './types';

type Base = [label: string, height: number, chest: number, waist: number, hip: number];

const KIDS: Base[] = [
  ['0', 68, 44, 43, 44],
  ['1', 80, 48, 47, 49],
  ['2', 92, 52, 49, 53],
  ['3', 98, 54, 50, 55],
  ['4', 104, 56, 51, 57],
  ['5', 110, 58, 52, 59],
  ['6', 116, 60, 53, 62],
  ['7', 122, 63, 54, 65],
  ['8', 128, 66, 56, 68],
  ['9', 134, 69, 58, 72],
  ['10', 140, 72, 60, 76],
  ['11', 146, 76, 62, 80],
];

const ADULT: Base[] = [
  ['XS', 164, 82, 66, 90],
  ['S', 166, 88, 72, 96],
  ['M', 168, 94, 78, 102],
  ['L', 170, 100, 84, 108],
  ['XL', 172, 108, 92, 116],
  ['2XL', 174, 116, 100, 124],
  ['3XL', 176, 124, 108, 132],
];

const r1 = (n: number) => Math.round(n * 10) / 10;

function derive(group: SizeDef['group'], [, height, chest, waist, hip]: Base): Measurements {
  const kid = group === 'kids';
  return {
    height,
    chest,
    waist,
    hip,
    shoulder: r1(kid ? 3.2 + chest * 0.085 : 9.5 + chest * 0.04),
    neck: r1(kid ? 20 + chest * 0.34 : 24 + chest * 0.14),
    armLength: r1(height * (kid ? 0.3 : 0.34)),
    backLength: r1(height * (kid ? 0.2 : 0.245)),
    crotchDepth: r1(height * 0.15 + 2),
    skirtLength: r1(height * (kid ? 0.2 : 0.32)),
  };
}

function build(group: SizeDef['group'], rows: Base[]): SizeDef[] {
  return rows.map((b) => ({ label: group === 'kids' ? `${b[0]}Y` : b[0], group, m: derive(group, b) }));
}

export const SIZE_TABLES: Record<SizeRange, SizeDef[]> = {
  'kids-0-11': build('kids', KIDS),
  'adult-xs-3xl': build('adult', ADULT),
};

/** "0–11 years", "kids", "XS–3XL", "adult" (case/dash tolerant) → a range; anything else → undefined. */
export function parseSizeRange(input: string | undefined): SizeRange | undefined {
  const s = (input ?? '').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '');
  if (!s) return undefined;
  if (s === 'kids-0-11' || s === 'adult-xs-3xl') return s;
  if (/kid|child|year|0-11|ბავშ/.test(s)) return 'kids-0-11';
  if (/adult|xs|3xl|women|men|ზრდასრ/.test(s)) return 'adult-xs-3xl';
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

/** Rows of the size measurement chart (cm). */
export function sizeChartRows(sizes: SizeDef[]): string[][] {
  return sizes.map((s) => [s.label, String(s.m.height), String(s.m.chest), String(s.m.waist), String(s.m.hip)]);
}
