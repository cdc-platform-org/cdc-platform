/**
 * Sewing pattern studio — the garment-specific size measurement chart (cm and inches).
 * Exports: SizeChart, buildSizeChart, chartTable, chartPrims, cmToIn, sizeLabel.
 *
 * Columns depend on the garment (a hat shows head circumference, trousers show waist/hip/rise/outseam, a scarf shows
 * length × width). Body figures come from the size table; garment lengths are measured on the real pattern pieces, so
 * the chart always matches what is printed. Values are stored in cm; inches are derived when rendered, which is also
 * what makes the chart admin-editable (the editor changes cm, every PDF re-renders both units).
 */
import { buildPieces } from './garments';
import { headCircumference } from './blocksMore';
import { bbox, flatten } from './geometry';
import { sizesFor } from './sizes';
import type { Prim } from './drawing';
import type { GarmentType, PatternSpec, SizeDef } from './types';

export interface ChartColumn {
  key: string;
  en: string;
  ka: string;
}
export interface SizeChart {
  columns: ChartColumn[];
  rows: Array<{ size: string; cm: number[] }>;
}

const COL: Record<string, ChartColumn> = {
  height: { key: 'height', en: 'Height', ka: 'სიმაღლე' },
  chest: { key: 'chest', en: 'Chest', ka: 'მკერდი' },
  waist: { key: 'waist', en: 'Waist', ka: 'წელი' },
  hip: { key: 'hip', en: 'Hip', ka: 'თეძო' },
  shoulder: { key: 'shoulder', en: 'Shoulder', ka: 'მხარი' },
  neck: { key: 'neck', en: 'Neck', ka: 'კისერი' },
  length: { key: 'length', en: 'Length', ka: 'სიგრძე' },
  sleeve: { key: 'sleeve', en: 'Sleeve', ka: 'სახელო' },
  rise: { key: 'rise', en: 'Rise', ka: 'უბის სიღრმე' },
  inseam: { key: 'inseam', en: 'Inseam', ka: 'შიდა ნაკერის სიგრძე' },
  outseam: { key: 'outseam', en: 'Outseam', ka: 'გარე ნაკერის სიგრძე' },
  head: { key: 'head', en: 'Head circ.', ka: 'თავი' },
  crown: { key: 'crown', en: 'Crown', ka: 'დიამეტრი' },
  brim: { key: 'brim', en: 'Brim', ka: 'ფარფლი' },
  sideh: { key: 'sideh', en: 'Band', ka: 'ზოლი' },
  width: { key: 'width', en: 'Width', ka: 'სიგანე' },
  total: { key: 'total', en: 'Length', ka: 'სიგრძე' },
};

const TOP = ['height', 'chest', 'waist', 'hip', 'shoulder', 'length', 'sleeve'];
const KEYS: Record<GarmentType, string[]> = {
  tshirt: TOP,
  hoodie: TOP,
  jacket: TOP,
  shirt: TOP,
  vest: ['height', 'chest', 'waist', 'hip', 'shoulder', 'length'],
  dress: ['height', 'chest', 'waist', 'hip', 'length'],
  skirt: ['height', 'waist', 'hip', 'length'],
  trousers: ['height', 'waist', 'hip', 'rise', 'inseam', 'outseam'],
  shorts: ['height', 'waist', 'hip', 'rise', 'inseam', 'outseam'],
  apron: ['height', 'neck', 'waist', 'length'],
  hat: ['head', 'crown', 'brim', 'sideh'],
  scarf: ['total', 'width'],
  sweatshirt: TOP,
  joggers: ['height', 'waist', 'hip', 'rise', 'inseam', 'outseam'],
  tracksuit: ['height', 'chest', 'waist', 'hip', 'length', 'sleeve', 'inseam', 'outseam'],
  tote: ['width', 'length'],
};

const BODY_PIECE: Partial<Record<GarmentType, string>> = {
  tshirt: 'front',
  hoodie: 'front',
  jacket: 'front',
  shirt: 'front',
  vest: 'front',
  dress: 'front',
  skirt: 'skirt-front',
  trousers: 'leg-front',
  shorts: 'leg-front',
  apron: 'apron-body',
  scarf: 'scarf-panel',
  tote: 'bag-panel',
  sweatshirt: 'front',
  joggers: 'leg-front',
  tracksuit: 'front',
};

const r1 = (n: number) => Math.round(n * 10) / 10;
export const cmToIn = (cm: number) => Math.round((cm / 2.54) * 10) / 10;

/** Size label for one language: kids "4y" / "0/3m" read "4 წ." / "0/3 თვ." in Georgian; XS–3XL stay as they are. */
export const sizeLabel = (label: string, lang: 'en' | 'ka' | 'both' = 'both'): string =>
  lang === 'ka' ? label.replace(/^([\d/]+)\s*y$/i, '$1 წ.').replace(/^([\d/]+)\s*m$/i, '$1 თვ.') : label;

function value(key: string, garment: GarmentType, sz: SizeDef): number {
  const pieces = buildPieces(garment, sz);
  const box = (id: string) => {
    const p = pieces.find((x) => x.id === id);
    return p ? bbox(flatten(p.edges).pts) : undefined;
  };
  const body = box(BODY_PIECE[garment] ?? '');
  const m = sz.m;
  switch (key) {
    case 'height': return m.height;
    case 'chest': return m.chest;
    case 'waist': return m.waist;
    case 'hip': return m.hip;
    case 'shoulder': return m.shoulder;
    case 'neck': return m.neck;
    case 'rise': return m.crotchDepth;
    case 'length': return r1((body?.h ?? 0) / 10);
    // The tracksuit's body piece is the sweatshirt, so trouser lengths come from its own leg piece.
    case 'outseam': return r1(((box('leg-front') ?? body)?.h ?? 0) / 10);
    case 'inseam': return r1(((box('leg-front') ?? body)?.h ?? 0) / 10 - m.crotchDepth);
    case 'sleeve': return r1((box('sleeve')?.h ?? 0) / 10);
    case 'head': return headCircumference(sz);
    case 'crown': return r1((box('crown')?.w ?? 0) / 10);
    case 'brim': return r1((box('brim')?.h ?? 0) / 10 - headCircumference(sz) / (2 * Math.PI));
    case 'sideh': return r1((box('hat-side')?.h ?? 0) / 10);
    case 'width': return r1(((garment === 'tote' ? box('bag-panel') : box('scarf-panel'))?.w ?? 0) / 10);
    case 'total': return r1((body?.h ?? 0) / 10);
    default: return 0;
  }
}

export function buildSizeChart(spec: PatternSpec): SizeChart {
  const keys = KEYS[spec.garment];
  const columns = keys.map((k) => COL[k]);
  const rows = sizesFor(spec.range, spec.sizes).map((sz) => ({ size: sz.label, cm: keys.map((k) => r1(value(k, spec.garment, sz))) }));
  return { columns, rows };
}

/** Cell text "56.0 / 22.0" (cm / in) for the plain-text and image versions. */
export function chartTable(chart: SizeChart, lang: 'en' | 'ka' | 'both' = 'both'): { header: string[]; rows: string[][] } {
  const name = (c: ChartColumn) => (lang === 'en' ? c.en : lang === 'ka' ? c.ka : `${c.en} · ${c.ka}`);
  return {
    header: ['Size', ...chart.columns.map(name)],
    rows: chart.rows.map((r) => [r.size, ...r.cm.map((v) => `${v.toFixed(1)} / ${cmToIn(v).toFixed(1)}`)]),
  };
}

export const chartAsText = (chart: SizeChart): string => {
  const { header, rows } = chartTable(chart, 'en');
  return [`${header.join('\t')}\t(cm / in)`, ...rows.map((r) => r.join('\t'))].join('\n');
};

const INK = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';

/**
 * Drawing primitives for the chart (mm): a title line, a two-line header (EN over KA) and one row per size with
 * "cm / in" cells. Returns the primitives and the height used, so callers can stack content below it.
 */
export function chartPrims(chart: SizeChart, x: number, y: number, width: number, opts: { font?: number; title?: boolean; lang?: 'en' | 'ka' | 'both' } = {}): { prims: Prim[]; height: number } {
  const font = opts.font ?? 3.2;
  const lang = opts.lang ?? 'both';
  const rowH = font * 1.45;
  const prims: Prim[] = [];
  let cy = y;
  if (opts.title !== false) {
    const title = lang === 'en' ? 'SIZE CHART  (cm / inch)' : lang === 'ka' ? 'ზომების ცხრილი  (სმ)' : 'SIZE CHART · ზომების ცხრილი  (cm / inch)';
    prims.push({ t: 'text', x, y: cy + font * 1.1, size: font * 1.25, text: title, anchor: 'start', color: INK, bold: true });
    cy += font * 2.2;
  }
  const first = Math.min(16, width * 0.12);
  const colW = (width - first) / Math.max(chart.columns.length, 1);
  const headH = rowH * 2.1;
  prims.push({ t: 'rect', x, y: cy, w: width, h: headH, style: { stroke: '#e0e7ff', width: 0, fill: '#e0e7ff' } });
  prims.push({ t: 'text', x: x + 1.2, y: cy + rowH * 1.3, size: font, text: lang === 'ka' ? 'ზომა' : 'Size', anchor: 'start', color: ACCENT, bold: true });
  chart.columns.forEach((c, i) => {
    const cx = x + first + i * colW + 1.2;
    // Long Georgian terms (e.g. "გარე ნაკერის სიგრძე") shrink to fit their column instead of running into the next one.
    const fit = (text: string, size: number) => size * Math.min(1, (colW - 2) / Math.max(text.length * size * 0.6, 0.1));
    if (lang === 'both') {
      prims.push({ t: 'text', x: cx, y: cy + rowH * 0.85, size: fit(c.en, font * 0.92), text: c.en, anchor: 'start', color: ACCENT, bold: true });
      prims.push({ t: 'text', x: cx, y: cy + rowH * 1.75, size: fit(c.ka, font * 0.92), text: c.ka, anchor: 'start', color: ACCENT });
    } else {
      // One language: a single header row, wrapped onto two lines when the term is long.
      const text = lang === 'en' ? c.en : c.ka || c.en;
      const words = text.split(' ');
      const half = Math.ceil(words.length / 2);
      const two = text.length * font * 0.55 > colW - 2 && words.length > 1;
      const lines = two ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : [text];
      lines.forEach((l, li) => prims.push({ t: 'text', x: cx, y: cy + rowH * (two ? 0.85 + li * 0.9 : 1.3), size: fit(l, font * 0.92), text: l, anchor: 'start', color: ACCENT, bold: true }));
    }
  });
  cy += headH;
  chart.rows.forEach((r) => {
    const ty = cy + rowH * 0.95;
    prims.push({ t: 'text', x: x + 1.2, y: ty, size: font, text: sizeLabel(r.size, lang), anchor: 'start', color: INK, bold: true });
    // Georgian buyers measure in centimetres only; English and bilingual charts show cm / inch.
    r.cm.forEach((v, i) => prims.push({ t: 'text', x: x + first + i * colW + 1.2, y: ty, size: font, text: lang === 'ka' ? v.toFixed(1) : `${v.toFixed(1)} / ${cmToIn(v).toFixed(1)}`, anchor: 'start', color: INK }));
    prims.push({ t: 'poly', pts: [{ x, y: cy + rowH }, { x: x + width, y: cy + rowH }], closed: false, style: { stroke: '#e5e7eb', width: 0.12 } });
    cy += rowH;
  });
  const foot =
    lang === 'en'
      ? 'cm / inch · body measurements plus the measured finished pattern lengths'
      : lang === 'ka'
        ? 'სანტიმეტრებში · სხეულის ზომები და თარგის დასრულებული სიგრძეები'
        : 'cm / inch · body measurements plus the measured finished pattern lengths · სხეულის ზომები და თარგის სიგრძეები';
  prims.push({ t: 'text', x, y: cy + font * 1.2, size: font * 0.85, text: foot, anchor: 'start', color: MUTED });
  return { prims, height: cy + font * 1.8 - y };
}

/** Height chartPrims will use (for layout before drawing). */
export const chartHeight = (chart: SizeChart, font = 3.2, title = true) => (title ? font * 2.2 : 0) + font * 1.45 * 2.1 + chart.rows.length * font * 1.45 + font * 1.8;
