/**
 * Sewing pattern studio — English listing graphics for Etsy / the store (cover, size chart, print guide, flat-lay).
 * Exports: buildMockups, PatternMockups, toJpeg, MOCKUP_W, MOCKUP_H.
 *
 * Each graphic is typeset as a PDF page from the same drawing primitives as the pattern and rasterised
 * (the same route the other product formats use), so fonts and the pattern preview are identical everywhere.
 */
import sharp from 'sharp';
import { PDFDocument, type PDFPage } from 'pdf-lib';
import { renderPdfPages } from '../productAgent/files';
import { transformPrims, type Drawing, type Prim } from './drawing';
import { flatSketch, primsBox } from './flatSketch';
import { MM_PT, PdfFonts, drawPrims } from './pdf';
import { RANGE_INFO } from './sizes';
import { chartTable, type SizeChart } from './sizeChart';
import { GARMENT_LABELS } from './spec';
import { computeTiling } from './tiling';
import { primBBox } from './drawing';
import type { GradedPattern } from './types';

export interface PatternMockups {
  cover: Buffer;
  sizeChart: Buffer;
  printGuide: Buffer;
  flatLay: Buffer;
  // Every English string printed on the graphics (kept for the Etsy text guardrail).
  texts: string[];
}

const W = 400;
const H = 300;
export const MOCKUP_W = W;
export const MOCKUP_H = H;
const INK = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';
const PAPER = '#f5f3ff';

const wrap = (s: string, max: number): string[] => {
  const lines: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = `${cur} ${w}`.trim();
  }
  if (cur) lines.push(cur);
  return lines;
};

/** Typesets one 400 × 300 mm listing graphic and rasterises it; `extra` may draw more (e.g. an embedded PDF page) on top. */
export async function toJpeg(prims: Prim[], extra?: (doc: PDFDocument, page: PDFPage) => Promise<void>): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fonts = new PdfFonts(doc);
  const page = doc.addPage([W * MM_PT, H * MM_PT]);
  await drawPrims(page, fonts, [{ t: 'rect', x: 0, y: 0, w: W, h: H, style: { stroke: PAPER, width: 0, fill: PAPER } }, ...prims], { ox: 0, oy: 0, pageHpt: H * MM_PT });
  if (extra) await extra(doc, page);
  const pdf = Buffer.from(await doc.save());
  const [png] = await renderPdfPages(pdf, 1, 2000);
  return sharp(png).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
}

const T = (x: number, y: number, size: number, text: string, extra: Partial<Extract<Prim, { t: 'text' }>> = {}): Prim => ({ t: 'text', x, y, size, text, anchor: 'start', color: INK, ...extra });
const badge = (x: number, y: number, w: number, text: string): Prim[] => [
  { t: 'rect', x, y, w, h: 12, style: { stroke: ACCENT, width: 0, fill: ACCENT } },
  T(x + w / 2, y + 8, 6, text, { anchor: 'middle', color: '#ffffff', bold: true }),
];

export async function buildMockups(pattern: GradedPattern, drawing: Drawing, sizeChart: SizeChart): Promise<PatternMockups> {
  const { spec } = pattern;
  const label = GARMENT_LABELS[spec.garment].en;
  const info = RANGE_INFO[spec.range];
  const rangeEn = `Sizes ${info.span.replace('years', 'Years')}`;
  const texts: string[] = [];
  const t = (x: number, y: number, size: number, s: string, extra: Partial<Extract<Prim, { t: 'text' }>> = {}) => {
    texts.push(s);
    return T(x, y, size, s, extra);
  };

  // 1) Cover: title + the graded sheet on a "paper".
  const cover: Prim[] = [];
  const titleLines = wrap(`${label} Sewing Pattern`, 13);
  const titleSize = Math.min(21, 150 / (Math.max(...titleLines.map((l) => l.length)) * 0.64));
  titleLines.forEach((l, i) => cover.push(t(22, 62 + i * titleSize * 1.15, titleSize, l, { bold: true, color: INK })));
  cover.push(t(22, 128, 9, rangeEn, { color: ACCENT, bold: true }));
  cover.push(t(22, 142, 6.5, `${info.audienceEn} · Graded PDF · ${spec.brand}`, { color: MUTED }));
  ['A4 home print + A0 copyshop', 'Seam allowances included', 'Instant digital download'].forEach((s, i) => cover.push(t(22, 170 + i * 11, 6.2, `+ ${s}`, { color: INK })));
  cover.push(...badge(22, 232, 120, 'INSTANT DOWNLOAD'));
  const k = Math.min(215 / drawing.w, 262 / drawing.h);
  const px = 400 - 22 - drawing.w * k;
  cover.push({ t: 'rect', x: px - 4, y: 16, w: drawing.w * k + 8, h: drawing.h * k + 8, style: { stroke: '#d1d5db', width: 0.6, fill: '#ffffff' } });
  cover.push(...transformPrims(drawing.prims, k, px, 20));

  // 2) Size chart
  const chart: Prim[] = [t(20, 30, 14, `${label} Size Chart (cm / inch)`, { bold: true }), t(20, 42, 6, `${spec.brand} · ${rangeEn}`, { color: MUTED })];
  const table = chartTable(sizeChart, 'en');
  const colW = 360 / table.header.length;
  const rowH = Math.min(15, 220 / (table.rows.length + 1));
  const fs = Math.min(7, rowH * 0.5, colW * 0.12);
  [table.header, ...table.rows].forEach((r, ri) => {
    const y = 66 + ri * rowH;
    if (ri === 0) chart.push({ t: 'rect', x: 20, y: y - rowH + 4, w: 360, h: rowH, style: { stroke: ACCENT, width: 0, fill: '#e0e7ff' } });
    r.forEach((c, ci) => chart.push(t(24 + ci * colW, y, fs, c, { bold: ri === 0 || ci === 0, color: ri === 0 ? ACCENT : INK })));
    chart.push({ t: 'poly', pts: [{ x: 20, y: y + 3 }, { x: 380, y: y + 3 }], closed: false, style: { stroke: '#e5e7eb', width: 0.25 } });
  });

  // 3) Print guide: mini page grid + steps
  const tiling = computeTiling(drawing.w, drawing.h, drawing.prims.map(primBBox));
  const guide: Prim[] = [t(20, 30, 14, 'Print at Home on A4', { bold: true }), t(20, 42, 6, `${tiling.pages.length} pages · ${tiling.cols} × ${tiling.rows} grid · numbered, with alignment diamonds`, { color: MUTED })];
  const gk = Math.min(150 / (tiling.cols * tiling.stepX + tiling.overlap), 215 / (tiling.rows * tiling.stepY + tiling.overlap));
  tiling.tiles.forEach((tile) => {
    const x = 24 + tile.col * tiling.stepX * gk;
    const y = 58 + tile.row * tiling.stepY * gk;
    guide.push({ t: 'rect', x, y, w: tiling.winW * gk, h: tiling.winH * gk, style: { stroke: tile.number ? INK : '#d1d5db', width: 0.4, fill: tile.number ? '#ffffff' : '#eef0f3' } });
    if (tile.number) guide.push(t(x + (tiling.winW * gk) / 2, y + (tiling.winH * gk) / 2 + 4, Math.min(12, tiling.winW * gk * 0.5), String(tile.number), { anchor: 'middle', bold: true, color: ACCENT }));
  });
  ['1. Print at 100% — "Actual size"', '2. Check the 100 mm test square', '3. Trim the pages along the border', '4. Match the diamonds and tape', '5. Cut your size and sew!'].forEach((s, i) => guide.push(t(205, 78 + i * 24, 8.5, s, { bold: i === 0 })));
  guide.push(...badge(205, 220, 150, 'A4 · A0 · SVG INCLUDED'));

  // 4) Flat-lay: technical flat sketches + what's inside
  const flat: Prim[] = [t(20, 30, 14, 'Technical Flat Sketch', { bold: true }), t(20, 42, 6, 'Front and back · cover sheet with parts list & fabric advice', { color: MUTED })];
  (['front', 'back'] as const).forEach((view, i) => {
    const sk = flatSketch(spec, view);
    const bb = primsBox(sk);
    const kk = Math.min(100 / Math.max(bb.w, 1), 150 / Math.max(bb.h, 1));
    const cx = 80 + i * 110;
    flat.push(...transformPrims(sk, kk, cx - ((bb.minX + bb.maxX) / 2) * kk, 70 - bb.minY * kk));
    flat.push(t(cx, 62, 6.5, view === 'front' ? 'FRONT' : 'BACK', { anchor: 'middle', bold: true, color: MUTED }));
  });
  ['Graded sizes in colour-coded lines', 'Grainlines, fold lines, notches', 'Cut counts on every piece', 'Parts list and size chart', 'Fabric & notions guide'].forEach((s, i) => flat.push(t(262, 82 + i * 20, 7.5, `+ ${s}`)));

  const [c, s, g, f] = await Promise.all([toJpeg(cover), toJpeg(chart), toJpeg(guide), toJpeg(flat)]);
  return { cover: c, sizeChart: s, printGuide: g, flatLay: f, texts };
}
