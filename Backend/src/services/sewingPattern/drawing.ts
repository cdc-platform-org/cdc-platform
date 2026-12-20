/**
 * Sewing pattern studio — the pattern sheet as a list of drawing primitives (mm, y down) + the SVG renderer.
 * Exports: Drawing, Prim, Style, SIZE_STYLES, styleForSize, layoutSheet, buildSheetDrawing, drawingToSvg, primBBox,
 * cutLabel, SHEET_ROLL_WIDTH_MM.
 *
 * One drawing feeds every output: the SVG deliverable, the full-size plotter PDF and the tiled A4 PDF (pdf.ts) — so the
 * three can never disagree. Text is bilingual (EN + KA); size legend/colour key is part of the sheet header.
 */
import { chartHeight, chartPrims, type SizeChart } from './sizeChart';
import { bbox, dist, P } from './geometry';
import type { GradedPattern, GradedPiece, Point } from './types';

export interface Style {
  stroke: string;
  width: number; // mm
  dash?: number[]; // mm
  fill?: string;
}

export type Prim =
  | { t: 'poly'; pts: Point[]; closed: boolean; style: Style }
  | { t: 'rect'; x: number; y: number; w: number; h: number; style: Style }
  | { t: 'text'; x: number; y: number; size: number; text: string; anchor: 'start' | 'middle' | 'end'; color: string; bold?: boolean; rotate?: 0 | -90; opacity?: number };

export interface Drawing {
  w: number;
  h: number;
  prims: Prim[];
}

// Distinct colours + four stroke patterns; adjacent sizes always differ in BOTH so a size reads on a black-and-white print too.
const COLORS = ['#d62828', '#1d4ed8', '#15803d', '#c2410c', '#7e22ce', '#0e7490', '#be185d', '#4d7c0f', '#92400e', '#334155', '#a21caf', '#0f766e', '#ca8a04', '#0369a1', '#9d174d', '#166534'];
const DASHES: Array<{ name: 'solid' | 'dashed' | 'dotted' | 'dash-dot'; dash: number[] | undefined }> = [
  { name: 'solid', dash: undefined },
  { name: 'dashed', dash: [5, 2.5] },
  { name: 'dotted', dash: [0.8, 1.8] },
  { name: 'dash-dot', dash: [5, 1.6, 0.8, 1.6] },
];
export const SIZE_STYLES = DASHES.map((d) => d.name);

export function styleForSize(index: number): Style & { pattern: (typeof DASHES)[number]['name'] } {
  const d = DASHES[index % DASHES.length];
  return { stroke: COLORS[index % COLORS.length], width: 0.45, dash: d.dash, pattern: d.name };
}

const CHART_FONT = 3.6; // mm — legible on a 1:1 A0 print
export const SHEET_ROLL_WIDTH_MM = 914; // 36" plotter roll; the A0 width (841) fits inside it
const MARGIN = 20;
const GAP = 26;
const NOTE_H = 24;
const INK = '#111827';
const MUTED = '#6b7280';

export function cutLabel(cut: GradedPiece['cut']): { en: string; ka: string } {
  const fabric = cut.fabric === 'rib' ? { en: ' · RIB FABRIC', ka: ' · რიბანა' } : cut.fabric === 'interfacing' ? { en: ' · INTERFACING', ka: ' · ფლიზელინი' } : { en: '', ka: '' };
  if (cut.onFold) return { en: `CUT 1 ON FOLD${fabric.en}`, ka: `გამოჭერით 1 ცალი ქსოვილის ნაკეცზე${fabric.ka}` };
  if (cut.count === 1) return { en: `CUT 1${fabric.en}`, ka: `გამოჭერით 1 ცალი${fabric.ka}` };
  return cut.mirror
    ? { en: `CUT 2, MIRRORED PAIR${fabric.en}`, ka: `გამოჭერით 2 ცალი, სარკისებურად${fabric.ka}` }
    : { en: `CUT ${cut.count}${fabric.en}`, ka: `გამოჭერით ${cut.count} ცალი${fabric.ka}` };
}

function pieceBox(piece: GradedPiece) {
  return bbox(Object.values(piece.cutLine).flat());
}

export interface Placement {
  id: string;
  dx: number;
  dy: number;
}

export function layoutSheet(pattern: GradedPattern, maxWidth = SHEET_ROLL_WIDTH_MM, extraHeader = 0): { placements: Placement[]; width: number; height: number; headerH: number } {
  const headerH = headerHeight(pattern) + extraHeader;
  const cells = pattern.pieces
    .map((p) => ({ p, bb: pieceBox(p) }))
    .sort((a, b) => b.bb.h - a.bb.h);
  const placements: Placement[] = [];
  let x = MARGIN;
  let y = MARGIN + headerH;
  let rowH = 0;
  let widest = 0;
  for (const { p, bb } of cells) {
    const cw = bb.w;
    const ch = bb.h + NOTE_H;
    if (x > MARGIN && x + cw > maxWidth - MARGIN) {
      x = MARGIN;
      y += rowH + GAP;
      rowH = 0;
    }
    placements.push({ id: p.id, dx: x - bb.minX, dy: y - bb.minY });
    x += cw + GAP;
    widest = Math.max(widest, x - GAP + MARGIN);
    rowH = Math.max(rowH, ch);
  }
  return { placements, width: Math.max(widest, Math.min(maxWidth, 560)), height: y + rowH + MARGIN, headerH };
}

function legendRows(pattern: GradedPattern): number {
  return Math.ceil(pattern.spec.sizes.length / 5);
}

function headerHeight(pattern: GradedPattern): number {
  // Tall enough for the 100 mm scale-check square.
  return Math.max(62 + legendRows(pattern) * 11, 112);
}

function nearestOnPolygon(pt: Point, poly: Point[]): Point {
  let best = poly[0];
  let bestD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const len2 = abx * abx + aby * aby || 1;
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * abx + (pt.y - a.y) * aby) / len2));
    const q = P(a.x + abx * t, a.y + aby * t);
    const d = dist(pt, q);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

function arrow(a: Point, b: Point, color: string): Prim[] {
  const L = dist(a, b) || 1;
  const ux = (b.x - a.x) / L;
  const uy = (b.y - a.y) / L;
  const head = (tip: Point, s: number): Prim => ({
    t: 'poly',
    closed: true,
    pts: [tip, P(tip.x - s * 5 * ux - 1.6 * -uy, tip.y - s * 5 * uy - 1.6 * ux), P(tip.x - s * 5 * ux + 1.6 * -uy, tip.y - s * 5 * uy + 1.6 * ux)],
    style: { stroke: color, width: 0.2, fill: color },
  });
  return [{ t: 'poly', pts: [a, b], closed: false, style: { stroke: color, width: 0.4 } }, head(b, 1), head(a, -1)];
}

/** The whole graded sheet: header (title, brand, scale square, size legend) + every piece with all sizes nested. */
export function buildSheetDrawing(pattern: GradedPattern, maxWidth = SHEET_ROLL_WIDTH_MM, chart?: SizeChart): Drawing {
  const { spec } = pattern;
  const chartH = chart ? chartHeight(chart, CHART_FONT) + 8 : 0;
  const layout = layoutSheet(pattern, maxWidth, chartH);
  const prims: Prim[] = [];
  const text = (x: number, y: number, size: number, s: string, extra: Partial<Extract<Prim, { t: 'text' }>> = {}) =>
    prims.push({ t: 'text', x, y, size, text: s, anchor: 'start', color: INK, ...extra });

  // Header
  const sq = layout.width - MARGIN - 100;
  const titleSize = Math.min(9, (sq - MARGIN - 10) / (Math.max(spec.title.length, 1) * 0.66));
  text(MARGIN, MARGIN + 9, titleSize, spec.title, { bold: true });
  text(MARGIN, MARGIN + 17, 4.6, `${spec.brand} · ${spec.sizes[0]}–${spec.sizes[spec.sizes.length - 1]}`, { color: MUTED });
  text(MARGIN, MARGIN + 25, 3.8, `Seam allowance ${spec.seamAllowanceMm} mm and hem ${spec.hemAllowanceMm} mm are INCLUDED · ნაკერის მარაგი ${spec.seamAllowanceMm} მმ და ბოლოს მარაგი ${spec.hemAllowanceMm} მმ შედის თარგში`, { color: MUTED });
  text(MARGIN, MARGIN + 31, 3.8, 'Print at 100% / Actual size — verify the 100 mm square · დაბეჭდეთ 100%-ზე, შეამოწმეთ 100 მმ კვადრატი', { color: MUTED });
  prims.push({ t: 'rect', x: sq, y: MARGIN, w: 100, h: 100, style: { stroke: INK, width: 0.35 } });
  text(sq + 50, MARGIN + 52, 4, '100 mm × 100 mm', { anchor: 'middle' });
  text(sq + 50, MARGIN + 58, 3.4, 'SCALE CHECK · მასშტაბის შემოწმება', { anchor: 'middle', color: MUTED });
  // Legend / colour key
  const legendY = MARGIN + 42;
  const sizesStyled = spec.sizes.map((label, i) => ({ label, style: styleForSize(i) }));
  sizesStyled.forEach(({ label, style }, i) => {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const lx = MARGIN + col * 60;
    const ly = legendY + row * 11;
    prims.push({ t: 'poly', pts: [P(lx, ly), P(lx + 22, ly)], closed: false, style: { stroke: style.stroke, width: 0.9, dash: style.dash } });
    text(lx + 25, ly + 1.5, 4.6, `${label} · ${style.pattern}`, { color: style.stroke, bold: true });
  });
  text(MARGIN, legendY - 4, 3.8, 'SIZE LEGEND / COLOUR KEY · ზომების ლეგენდა', { bold: true, color: MUTED });

  // Size chart (cm / inch) in the header block, under the colour key — only when the caller passes one (the A0 sheet and SVG do).
  if (chart) {
    const cw = Math.min(layout.width - 2 * MARGIN, 280);
    prims.push(...chartPrims(chart, MARGIN, MARGIN + headerHeight(pattern) + 2, cw, { font: CHART_FONT }).prims);
  }

  const place = new Map(layout.placements.map((p) => [p.id, p]));
  const mid = spec.sizes[Math.floor((spec.sizes.length - 1) / 2)];
  for (const piece of pattern.pieces) {
    const pl = place.get(piece.id);
    if (!pl) continue;
    const mv = (pts: Point[]) => pts.map((p) => P(p.x + pl.dx, p.y + pl.dy));
    // Cutting lines, smallest size first so the largest sits on top.
    sizesStyled.forEach(({ label, style }) => {
      const poly = piece.cutLine[label];
      if (poly) prims.push({ t: 'poly', pts: mv(poly), closed: true, style: { stroke: style.stroke, width: style.width, dash: style.dash } });
    });
    // Sewing line of the middle size, thin grey dots.
    if (piece.stitch[mid]) prims.push({ t: 'poly', pts: mv(piece.stitch[mid]), closed: true, style: { stroke: '#9ca3af', width: 0.2, dash: [1, 1.4] } });
    // Notches on every size (tick through the allowance).
    sizesStyled.forEach(({ label, style }) => {
      const cl = piece.cutLine[label];
      for (const n of piece.notches[label] ?? []) {
        const q = nearestOnPolygon(n, cl);
        prims.push({ t: 'poly', pts: mv([n, q]), closed: false, style: { stroke: style.stroke, width: 0.5 } });
      }
    });
    const bb = pieceBox(piece);
    // Grainline
    prims.push(...arrow(P(piece.grain.a.x + pl.dx, piece.grain.a.y + pl.dy), P(piece.grain.b.x + pl.dx, piece.grain.b.y + pl.dy), INK));
    prims.push({ t: 'text', x: piece.grain.a.x + pl.dx + 3, y: (piece.grain.a.y + piece.grain.b.y) / 2 + pl.dy, size: 3.2, text: 'GRAINLINE · ძაფის მიმართულება', anchor: 'middle', color: INK, rotate: -90 });
    // Fold line marker
    if (piece.fold) {
      const a = P(piece.fold.a.x + pl.dx, piece.fold.a.y + pl.dy);
      const b = P(piece.fold.b.x + pl.dx, piece.fold.b.y + pl.dy);
      prims.push({ t: 'poly', pts: [a, b], closed: false, style: { stroke: '#dc2626', width: 0.9, dash: [8, 2, 2, 2] } });
      prims.push({ t: 'text', x: a.x - 2.2, y: (a.y + b.y) / 2, size: 3.2, text: 'PLACE ON FOLD · ნაჭრის ნაკეცის ხაზი', anchor: 'middle', color: '#dc2626', rotate: -90 });
    }
    // Name + cut count under the piece
    const label = cutLabel(piece.cut);
    const ny = pl.dy + bb.maxY + 7;
    const nx = pl.dx + bb.minX;
    prims.push({ t: 'text', x: nx, y: ny, size: 5.2, text: `${piece.nameEn} · ${piece.nameKa}`, anchor: 'start', color: INK, bold: true });
    prims.push({ t: 'text', x: nx, y: ny + 5.6, size: 3.8, text: `${label.en} · ${label.ka}`, anchor: 'start', color: INK });
    prims.push({ t: 'text', x: nx, y: ny + 10.8, size: 3.3, text: `${spec.brand} · ${piece.id.toUpperCase()}`, anchor: 'start', color: MUTED });
  }
  return { w: layout.width, h: layout.height, prims };
}

export function primBBox(p: Prim): { minX: number; minY: number; maxX: number; maxY: number } {
  if (p.t === 'rect') return { minX: p.x, minY: p.y, maxX: p.x + p.w, maxY: p.y + p.h };
  if (p.t === 'poly') {
    const b = bbox(p.pts);
    const pad = p.style.width;
    return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
  }
  const w = p.text.length * p.size * 0.62;
  if (p.rotate === -90) return { minX: p.x - p.size, minY: p.y - (p.anchor === 'middle' ? w / 2 : p.anchor === 'end' ? w : 0) - w, maxX: p.x + p.size, maxY: p.y + w };
  const x0 = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x;
  return { minX: x0, minY: p.y - p.size, maxX: x0 + w, maxY: p.y + p.size * 0.4 };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (n: number) => Math.round(n * 100) / 100;

export function drawingToSvg(d: Drawing): string {
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(d.w)}mm" height="${n2(d.h)}mm" viewBox="0 0 ${n2(d.w)} ${n2(d.h)}" font-family="'Noto Sans Georgian','FiraGO',Arial,sans-serif">`,
    `<rect width="${n2(d.w)}" height="${n2(d.h)}" fill="#ffffff"/>`,
  ];
  for (const p of d.prims) {
    if (p.t === 'rect') {
      out.push(`<rect x="${n2(p.x)}" y="${n2(p.y)}" width="${n2(p.w)}" height="${n2(p.h)}" fill="${p.style.fill ?? 'none'}" stroke="${p.style.stroke}" stroke-width="${p.style.width}"/>`);
    } else if (p.t === 'poly') {
      const pts = p.pts.map((q) => `${n2(q.x)},${n2(q.y)}`).join(' ');
      const dash = p.style.dash ? ` stroke-dasharray="${p.style.dash.join(' ')}"` : '';
      const tag = p.closed ? 'polygon' : 'polyline';
      out.push(`<${tag} points="${pts}" fill="${p.style.fill ?? 'none'}" stroke="${p.style.stroke}" stroke-width="${p.style.width}"${dash} stroke-linejoin="round" stroke-linecap="round"/>`);
    } else {
      const rot = p.rotate === -90 ? ` transform="rotate(-90 ${n2(p.x)} ${n2(p.y)})"` : '';
      const anchor = p.anchor === 'middle' ? ' text-anchor="middle"' : p.anchor === 'end' ? ' text-anchor="end"' : '';
      out.push(`<text x="${n2(p.x)}" y="${n2(p.y)}" font-size="${p.size}" fill="${p.color}"${p.bold ? ' font-weight="700"' : ''}${anchor}${rot}>${esc(p.text)}</text>`);
    }
  }
  out.push('</svg>');
  return out.join('\n');
}

/** Scales (k) and moves (dx, dy) primitives — used to place the sheet inside mockups and the spec pages. Stroke widths scale too. */
export function transformPrims(prims: Prim[], k: number, dx: number, dy: number): Prim[] {
  const tp = (p: Point) => P(p.x * k + dx, p.y * k + dy);
  return prims.map((p): Prim => {
    if (p.t === 'poly') return { ...p, pts: p.pts.map(tp), style: { ...p.style, width: p.style.width * k, dash: p.style.dash?.map((d) => d * k) } };
    if (p.t === 'rect') return { ...p, x: p.x * k + dx, y: p.y * k + dy, w: p.w * k, h: p.h * k, style: { ...p.style, width: p.style.width * k } };
    return { ...p, x: p.x * k + dx, y: p.y * k + dy, size: p.size * k };
  });
}
