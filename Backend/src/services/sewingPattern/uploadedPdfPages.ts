/**
 * Sewing pattern studio — "PDF import" page furniture, as drawing primitives in page mm (top-left origin, y down):
 * tile marks (trim border, crop marks, overlap diamonds, neighbour hints, footer, 5 cm ruler), the page-1 print check
 * (5 × 5 cm test square + sheet table), the per-sheet assembly map and the print-shop adhesive zones.
 * Exports: TileRef, pageNumberOf, tileMarks, overviewPrims, assemblyMapPrims, adhesiveZones, adhesivePrims,
 *          adhesiveLegendPrims, plotterCoverPrims, ASSEMBLY_STEPS.
 * Every page carries the brand / creator / studio credit (attribution.ts) in its margin or bottom block.
 *
 * Pure geometry + text: tileUploadedPdf.ts embeds the source pages and draws these on top. Positions come from the
 * Tiling that tiling.ts computed (window, step, overlap), so the marks of neighbouring pages always meet.
 */
import { attributionBlock, attributionLine, type Attribution } from './attribution';
import type { Prim, Style } from './drawing';
import type { Box, Tile, Tiling } from './tiling';
import type { ImportPlan, SourceSheet } from './tileUploadedPdf';

const INK = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';
const MAGENTA = '#ec008c';
const CYAN = '#00a3e0';

export interface TileRef {
  sheet: SourceSheet;
  tiling: Tiling;
  tile: Tile;
}

type TextExtra = Partial<Extract<Prim, { t: 'text' }>>;
const T = (x: number, y: number, size: number, text: string, extra: TextExtra = {}): Prim => ({ t: 'text', x, y, size, text, anchor: 'start', color: INK, ...extra });
const line = (pts: Array<{ x: number; y: number }>, style: Style): Prim => ({ t: 'poly', pts, closed: false, style });
const box = (b: Box, style: Style): Prim => ({ t: 'rect', x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY, style });
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** PDF page number (in the home-print file) of one tile: page 1 is the print check, tiles follow sheet by sheet. */
export const pageNumberOf = (sheet: SourceSheet, tile: Tile): number => (sheet.firstPage ?? 0) + (tile.number ?? 1) - 1;

const neighbour = (t: Tiling, tile: Tile, dc: number, dr: number): Tile | undefined => t.tiles.find((x) => x.col === tile.col + dc && x.row === tile.row + dr && x.number !== null);

// Bilingual steps printed on page 1 and on every assembly map (the overlap method: trim left/top, lay over the neighbour).
export const ASSEMBLY_STEPS = (overlap: number): string[] => [
  'Print at 100% / Actual size (turn OFF "Fit to page"). Measure the 5 cm test square on page 1 first.',
  'Trim the LEFT and TOP margin of each page along the grey border (keep it on the first column and the first row).',
  overlap > 0
    ? `Lay each page over its neighbour: the trimmed edge on the dotted line, the diamonds on top of each other (${overlap} mm overlap).`
    : 'Butt the trimmed edges together so the half-diamonds form whole diamonds.',
  'Tape row by row in the order of the assembly map, then cut out your size.',
  'დაბეჭდეთ 100%-ზე („Fit to page“ გამორთეთ). ჯერ პირველ გვერდზე 5 სმ კვადრატი გაზომეთ.',
  'თითოეულ გვერდს მარცხენა და ზედა ველი ნაცრისფერი ჩარჩოს გასწვრივ მოაჭერით (პირველ სვეტსა და პირველ რიგში ეს ველი დატოვეთ).',
  overlap > 0 ? `გვერდი მეზობელს ზემოდან დაადეთ: მოჭრილი კიდე — წერტილოვან ხაზზე, რომბები — ერთმანეთზე (გადაფარვა ${overlap} მმ).` : 'მოჭრილი კიდეები ერთმანეთს მიადეთ ისე, რომ ნახევარი რომბები მთლიან რომბებად შეერთდეს.',
  'დააწებეთ რიგ-რიგად ასაწყობი რუკის მიხედვით და გამოჭერით თქვენი ზომა.',
];

function wrapPrims(x: number, y: number, maxChars: number, size: number, lines: string[], gap = 1.42): { prims: Prim[]; y: number } {
  const prims: Prim[] = [];
  let cy = y;
  lines.forEach((s, i) => {
    let cur = '';
    const out: string[] = [];
    for (const w of `${i + 1 > lines.length / 2 ? i + 1 - lines.length / 2 : i + 1}. ${s}`.split(' ')) {
      if (`${cur} ${w}`.trim().length > maxChars && cur) {
        out.push(cur);
        cur = `   ${w}`;
      } else cur = cur ? `${cur} ${w}` : w;
    }
    out.push(cur);
    for (const l of out) {
      prims.push(T(x, cy, size, l));
      cy += size * gap;
    }
    cy += size * 0.35;
  });
  return { prims, y: cy };
}

function diamond(cx: number, cy: number, r: number): Prim[] {
  return [
    { t: 'poly', closed: true, pts: [{ x: cx, y: cy - r }, { x: cx + r, y: cy }, { x: cx, y: cy + r }, { x: cx - r, y: cy }], style: { stroke: INK, width: 0.25 } },
    { t: 'poly', closed: true, pts: [{ x: cx, y: cy - r }, { x: cx + r, y: cy }, { x: cx, y: cy }], style: { stroke: INK, width: 0.1, fill: INK } },
    line([{ x: cx - r - 1, y: cy }, { x: cx + r + 1, y: cy }], { stroke: INK, width: 0.15 }),
    line([{ x: cx, y: cy - r - 1 }, { x: cx, y: cy + r + 1 }], { stroke: INK, width: 0.15 }),
  ];
}

/** Everything printed around (and over) one tile's window. Passthrough A4 pages get only a small corner label. */
export function tileMarks(ref: TileRef, plan: ImportPlan, caption: string, credit: Attribution): Prim[] {
  const { sheet, tiling: t, tile } = ref;
  const no = pageNumberOf(sheet, tile);
  const id = `File ${sheet.file} · Sheet ${sheet.page}`;
  // An A4 source page fills the paper: only a tiny corner label, so nothing lands on its own content.
  if (sheet.mode === 'passthrough') return [T(t.pageW - 2.5, t.pageH - 1.6, 2.2, `${credit.organization} · ${id} · Page ${no}/${plan.totalPages} · გვ. ${no}`, { anchor: 'end', color: MUTED })];
  const m = t.margin;
  const X1 = m + t.winW;
  const Y1 = m + t.winH;
  const p: Prim[] = [{ t: 'rect', x: m, y: m, w: t.winW, h: t.winH, style: { stroke: '#9ca3af', width: 0.2 } }];
  // Crop marks in the margin, 1 mm clear of each window corner.
  const L = Math.max(1.5, Math.min(5, m - 1.5));
  for (const [cx, cy, sx, sy] of [[m, m, -1, -1], [X1, m, 1, -1], [m, Y1, -1, 1], [X1, Y1, 1, 1]]) {
    p.push(line([{ x: cx + sx, y: cy }, { x: cx + sx * (1 + L), y: cy }], { stroke: INK, width: 0.2 }));
    p.push(line([{ x: cx, y: cy + sy }, { x: cx, y: cy + sy * (1 + L) }], { stroke: INK, width: 0.2 }));
  }
  if (sheet.mode === 'tiled') {
    const o = t.overlap;
    const r = o > 0 ? Math.max(1.5, Math.min(3, o / 2 - 0.5)) : 3;
    const right = neighbour(t, tile, 1, 0);
    const left = neighbour(t, tile, -1, 0);
    const down = neighbour(t, tile, 0, 1);
    const up = neighbour(t, tile, 0, -1);
    // Diamonds sit on the middle of the overlap strip, at the same sheet point on both pages, so they meet when overlaid.
    const ys = [m + t.winH * 0.25, m + t.winH * 0.75];
    const xs = [m + t.winW * 0.25, m + t.winW * 0.75];
    if (right) ys.forEach((y) => p.push(...diamond(X1 - o / 2, y, r)));
    if (left) ys.forEach((y) => p.push(...diamond(m + o / 2, y, r)));
    if (down) xs.forEach((x) => p.push(...diamond(x, Y1 - o / 2, r)));
    if (up) xs.forEach((x) => p.push(...diamond(x, m + o / 2, r)));
    // Dotted placement line: the trimmed edge of the next page goes here.
    const dot: Style = { stroke: MUTED, width: 0.2, dash: [0.6, 1.2] };
    if (right && o > 0) p.push(line([{ x: X1 - o, y: m }, { x: X1 - o, y: Y1 }], dot));
    if (down && o > 0) p.push(line([{ x: m, y: Y1 - o }, { x: X1, y: Y1 - o }], dot));
    const hint = (n: Tile | undefined, x: number, y: number, vertical = false) => {
      if (n) p.push(T(x, y, 2.6, `join · შეაერთე ${pageNumberOf(sheet, n)}`, { anchor: 'middle', color: MUTED, ...(vertical ? { rotate: -90 as const } : {}) }));
    };
    hint(up, t.pageW / 2, Math.max(2.6, m - 2.2));
    // Bottom hint sits under the ruler (right part of the bottom margin): the left part carries the page label + credit.
    if (m >= 8) hint(down, t.pageW - m - 25, t.pageH - m + 6);
    hint(right, Math.min(t.pageW - 1, X1 + 3.4), t.pageH / 2, true);
    hint(left, Math.max(2.6, m - 1.4), t.pageH / 2, true);
    p.push(T(m, Math.max(2.4, m - 2.2), 2.8, `${no}`, { bold: true }));
    p.push(T(m + 6, Math.max(2.4, m - 2.2), 2.4, `Row ${tile.row + 1} / Col ${tile.col + 1}`, { color: MUTED }));
  }
  // Bottom margin, outside the window: page label, credit line and the 5 cm ruler (every page can be checked on its own).
  const label = `${caption} · ${id} · Row ${tile.row + 1} / Col ${tile.col + 1} · Page ${no} of ${plan.totalPages} · გვ. ${no}`;
  const rx = t.pageW - m - 50;
  if (m >= 8) {
    p.push(T(m, t.pageH - m + 3.2, 2.5, clip(label, 88), { color: MUTED }));
    p.push(T(m, t.pageH - m + 6, 2.2, attributionLine(credit, 'tile'), { color: MUTED }));
  } else {
    p.push(T(m, t.pageH - m / 2 + 0.8, 2, clip(`${label} · ${attributionLine(credit, 'tile')}`, 120), { color: MUTED }));
  }
  if (m >= 8) {
    const ry = t.pageH - m + 3;
    p.push(line([{ x: rx, y: ry }, { x: rx + 50, y: ry }], { stroke: INK, width: 0.3 }));
    for (let i = 0; i <= 5; i++) p.push(line([{ x: rx + i * 10, y: ry - 1.2 }, { x: rx + i * 10, y: ry + 1.2 }], { stroke: INK, width: 0.25 }));
    p.push(T(rx - 1.5, ry + 1, 2.4, '5 cm', { anchor: 'end', color: MUTED }));
  }
  return p;
}

const modeText = (s: SourceSheet): string =>
  s.mode === 'blank' ? 'blank — skipped' : s.mode === 'passthrough' ? 'A4 as is (1 page)' : s.mode === 'single' ? 'fits on A4 (1 page)' : `${s.tiling!.cols} × ${s.tiling!.rows} tiles`;

/** Page 1 of the home-print PDF: 5 × 5 cm test square, 10 cm ruler, settings, sheet table and how to assemble. */
export function overviewPrims(plan: ImportPlan, title: string, brand: string, credit: Attribution): Prim[] {
  const p: Prim[] = [
    { t: 'rect', x: 0, y: 0, w: 210, h: 30, style: { stroke: ACCENT, width: 0, fill: ACCENT } },
    T(14, 13, 6.4, clip(title, 52), { color: '#ffffff', bold: true }),
    T(14, 22, 3.6, `${brand} · A4 home print at 1:1 · A4 სახლში დასაბეჭდი, მასშტაბი 1:1`, { color: '#e0e7ff' }),
    T(14, 41, 4.4, 'PRINT CHECK · საკონტროლო კვადრატი', { bold: true }),
  ];
  // Test square: exactly 50 × 50 mm.
  p.push({ t: 'rect', x: 14, y: 46, w: 50, h: 50, style: { stroke: INK, width: 0.35 } });
  p.push(T(39, 72, 6, '5 × 5 cm', { anchor: 'middle', bold: true }), T(39, 79, 3, '5 × 5 სმ', { anchor: 'middle', color: MUTED }));
  // 10 cm ruler with mm ticks.
  const rx = 74;
  const ry = 52;
  p.push(line([{ x: rx, y: ry }, { x: rx + 100, y: ry }], { stroke: INK, width: 0.3 }));
  for (let i = 0; i <= 100; i++) p.push(line([{ x: rx + i, y: ry }, { x: rx + i, y: ry + (i % 10 === 0 ? 3.2 : i % 5 === 0 ? 2.2 : 1.2) }], { stroke: INK, width: i % 10 === 0 ? 0.25 : 0.12 }));
  for (let c = 0; c <= 10; c++) p.push(T(rx + c * 10, ry + 6.6, 2.4, String(c), { anchor: 'middle', color: MUTED }));
  p.push(T(rx, ry + 13, 3, 'cm · სმ', { color: MUTED }));
  p.push(T(rx, 74, 3.2, 'Measure the square: exactly 5 × 5 cm means the scale is right.'));
  p.push(T(rx, 79, 3.2, 'გაზომეთ კვადრატი: ზუსტად 5 × 5 სმ — მასშტაბი სწორია.', { color: MUTED }));
  p.push(T(rx, 87, 3.2, `Margin ${plan.margin} mm · overlap ${plan.overlap} mm · scale 1:1 (100%)`, { color: MUTED }));
  p.push(T(rx, 92, 3.2, `${plan.tilePages} pattern pages + ${plan.mapPages} assembly map(s) + this page = ${plan.totalPages}`, { color: MUTED }));

  p.push(T(14, 108, 4.4, 'SHEETS · ფურცლები', { bold: true }));
  const cols = [14, 28, 98, 132, 168];
  ['#', 'File / ფაილი', 'Size mm · ზომა', 'Layout · განლაგება', 'Pages · გვ.'].forEach((h, i) => p.push(T(cols[i], 115, 2.8, h, { color: ACCENT, bold: true })));
  let y = 120.5;
  const room = Math.max(1, Math.floor((196 - y) / 5));
  plan.sheets.slice(0, room).forEach((s) => {
    const n = s.tiling?.pages.length ?? 0;
    const pages = !n || s.firstPage === null ? '—' : n === 1 ? `${s.firstPage}` : `${s.firstPage}–${s.firstPage + n - 1}`;
    [`F${s.file}·S${s.page}`, clip(s.fileName, 38), `${s.wMm.toFixed(1)} × ${s.hMm.toFixed(1)}`, modeText(s), pages].forEach((c, i) => p.push(T(cols[i], y, 2.8, c, { color: s.mode === 'blank' ? MUTED : INK })));
    p.push(line([{ x: 14, y: y + 1.6 }, { x: 196, y: y + 1.6 }], { stroke: '#e5e7eb', width: 0.12 }));
    y += 5;
  });
  if (plan.sheets.length > room) p.push(T(14, y, 2.8, `+ ${plan.sheets.length - room} more sheets — see the assembly maps at the end`, { color: MUTED }));
  p.push(T(14, 206, 4.4, 'HOW TO ASSEMBLE · როგორ ავაწყოთ', { bold: true }));
  p.push(...wrapPrims(14, 213, 96, 3, ASSEMBLY_STEPS(plan.overlap)).prims);
  p.push(...attributionBlock(credit, 14, 274, 'both'));
  return p;
}

/** One A4 portrait page per tiled sheet: the window grid scaled down, every cell with its real page number. */
export function assemblyMapPrims(sheet: SourceSheet, plan: ImportPlan, title: string, brand: string, credit: Attribution): Prim[] {
  const t = sheet.tiling!;
  const first = sheet.firstPage ?? 0;
  const p: Prim[] = [
    T(14, 18, 6.4, 'ASSEMBLY MAP · ასაწყობი რუკა', { bold: true }),
    T(14, 25, 3.4, clip(`${title} · ${brand}`, 90), { color: MUTED }),
    T(14, 31, 3.4, clip(`File ${sheet.file} · Sheet ${sheet.page} — ${sheet.fileName}`, 90)),
    T(14, 37, 3.2, `${sheet.wMm.toFixed(1)} × ${sheet.hMm.toFixed(1)} mm · ${t.cols} × ${t.rows} = ${t.pages.length} pages (${first}–${first + t.pages.length - 1}) · overlap ${t.overlap} mm`, { color: MUTED }),
  ];
  const gx = 14;
  const gy = 44;
  const k = Math.min(182 / (t.cols * t.stepX + t.overlap), 150 / (t.rows * t.stepY + t.overlap));
  p.push({ t: 'rect', x: gx, y: gy, w: sheet.wMm * k, h: sheet.hMm * k, style: { stroke: ACCENT, width: 0.3, fill: '#eef2ff' } });
  for (const tile of t.tiles) {
    const x = gx + tile.col * t.stepX * k;
    const y = gy + tile.row * t.stepY * k;
    p.push({ t: 'rect', x, y, w: t.winW * k, h: t.winH * k, style: { stroke: INK, width: 0.25 } });
    const fs = Math.min(8, t.winW * k * 0.36, t.winH * k * 0.36);
    p.push(T(x + (t.winW * k) / 2, y + (t.winH * k) / 2 + fs * 0.35, fs, tile.number ? String(pageNumberOf(sheet, tile)) : '–', { anchor: 'middle', bold: true }));
  }
  const top = gy + (t.rows * t.stepY + t.overlap) * k + 10;
  p.push(...wrapPrims(14, top, 96, 3.2, ASSEMBLY_STEPS(t.overlap)).prims);
  p.push(...attributionBlock(credit, 14, 276, 'both'));
  return p;
}

/**
 * A4 cover sheet in front of the full-size plotter file: title, the sheet list with exact sizes and the credit block.
 * The uploaded pages themselves follow unchanged, so the credit never touches a pattern line.
 */
export function plotterCoverPrims(plan: ImportPlan, title: string, brand: string, credit: Attribution): Prim[] {
  const p: Prim[] = [
    { t: 'rect', x: 0, y: 0, w: 210, h: 30, style: { stroke: ACCENT, width: 0, fill: ACCENT } },
    T(14, 13, 6.4, clip(title, 52), { color: '#ffffff', bold: true }),
    T(14, 22, 3.6, `${brand} · full-size copyshop / plotter file · სრული ზომის ფაილი პლოტერისთვის`, { color: '#e0e7ff' }),
    T(14, 42, 3.6, 'Print pages 2 onwards at 100% (actual size) on a wide-format plotter. This cover page does not need printing.'),
    T(14, 48, 3.6, 'მე-2 გვერდიდან დაბეჭდეთ 100%-ზე (რეალური ზომით) ფართოფორმატიან პლოტერზე. ამ ყდის დაბეჭდვა საჭირო არ არის.', { color: MUTED }),
    T(14, 60, 4.4, 'SHEETS · ფურცლები', { bold: true }),
  ];
  const cols = [14, 30, 120, 166];
  ['Page · გვ.', 'File / ფაილი', 'Size mm · ზომა', 'Sheet · ფურცელი'].forEach((h, i) => p.push(T(cols[i], 67, 2.8, h, { color: ACCENT, bold: true })));
  let y = 72.5;
  const room = Math.max(1, Math.floor((250 - y) / 5));
  plan.sheets.slice(0, room).forEach((s, i) => {
    [String(i + 2), clip(s.fileName, 50), `${s.wMm.toFixed(1)} × ${s.hMm.toFixed(1)}`, `F${s.file}·S${s.page}`].forEach((c, ci) => p.push(T(cols[ci], y, 2.8, c, { color: s.mode === 'blank' ? MUTED : INK })));
    p.push(line([{ x: 14, y: y + 1.6 }, { x: 196, y: y + 1.6 }], { stroke: '#e5e7eb', width: 0.12 }));
    y += 5;
  });
  if (plan.sheets.length > room) p.push(T(14, y, 2.8, `+ ${plan.sheets.length - room} more sheets`, { color: MUTED }));
  p.push(...attributionBlock(credit, 14, 268, 'both', 'start', 1.15));
  return p;
}

// ---- print-shop adhesive zones (peel-and-stick) --------------------------------------------------------------------------

export interface AdhesiveZoneSet {
  // On THIS page: where the kiss-cut adhesive goes (front of the overlap strip the next page is laid on).
  adhesive: Array<{ box: Box; id: string; vertical: boolean }>;
  // On THIS page: where the neighbour's adhesive lands (this page's own overlap strip, trimmed edge side).
  target: Array<{ box: Box; id: string; vertical: boolean }>;
}

/**
 * Overlap method: each page's left/top margin is trimmed and the page is laid OVER its left/top neighbour. So the
 * adhesive sits on the right/bottom overlap strips (and the shared bottom-right corner), and the matching target boxes on
 * the next page's left/top strips cover exactly the same sheet area. Corners where four pages meet are their own zone.
 * Every box is inset `gap` mm from the trim line and the dotted placement line.
 */
export function adhesiveZones(ref: TileRef, gap = 1.5): AdhesiveZoneSet {
  const { sheet, tiling: t, tile } = ref;
  const out: AdhesiveZoneSet = { adhesive: [], target: [] };
  const o = t.overlap;
  if (sheet.mode !== 'tiled' || o < 2 * gap + 1) return out;
  const m = t.margin;
  const X0 = m;
  const Y0 = m;
  const X1 = m + t.winW;
  const Y1 = m + t.winH;
  const R = !!neighbour(t, tile, 1, 0);
  const Lf = !!neighbour(t, tile, -1, 0);
  const D = !!neighbour(t, tile, 0, 1);
  const U = !!neighbour(t, tile, 0, -1);
  const no = pageNumberOf(sheet, tile);
  const inset = (b: Box): Box => ({ minX: b.minX + gap, minY: b.minY + gap, maxX: b.maxX - gap, maxY: b.maxY - gap });
  if (R) out.adhesive.push({ box: inset({ minX: X1 - o, maxX: X1, minY: Y0 + (U ? o : 0), maxY: Y1 - (D ? o : 0) }), id: `${no}R`, vertical: true });
  if (D) out.adhesive.push({ box: inset({ minX: X0 + (Lf ? o : 0), maxX: X1 - (R ? o : 0), minY: Y1 - o, maxY: Y1 }), id: `${no}B`, vertical: false });
  if (R && D) out.adhesive.push({ box: inset({ minX: X1 - o, maxX: X1, minY: Y1 - o, maxY: Y1 }), id: `${no}C`, vertical: false });
  const leftTile = neighbour(t, tile, -1, 0);
  const upTile = neighbour(t, tile, 0, -1);
  const diag = neighbour(t, tile, -1, -1);
  if (leftTile) out.target.push({ box: inset({ minX: X0, maxX: X0 + o, minY: Y0 + (U ? o : 0), maxY: Y1 - (D ? o : 0) }), id: `${pageNumberOf(sheet, leftTile)}R`, vertical: true });
  if (upTile) out.target.push({ box: inset({ minX: X0 + (Lf ? o : 0), maxX: X1 - (R ? o : 0), minY: Y0, maxY: Y0 + o }), id: `${pageNumberOf(sheet, upTile)}B`, vertical: false });
  if (Lf && U && diag) out.target.push({ box: inset({ minX: X0, maxX: X0 + o, minY: Y0, maxY: Y0 + o }), id: `${pageNumberOf(sheet, diag)}C`, vertical: false });
  return out;
}

/** The adhesive-guide layer of one tile page: trim border, crop-mark frame, magenta adhesive and cyan target boxes. */
export function adhesivePrims(ref: TileRef, plan: ImportPlan, credit: Attribution): Prim[] {
  const { tiling: t } = ref;
  const z = adhesiveZones(ref);
  // Same frame, labels and credit as the print page (so the layers register), minus the "join" hints and diamonds.
  const p: Prim[] = tileMarks(ref, plan, 'ADHESIVE GUIDE', credit).filter((x) => (x.t === 'text' ? !x.text.startsWith('join') : !(x.t === 'poly' && x.closed)));
  const zone = (b: Box, color: string, label: string, vertical: boolean) => {
    p.push(box(b, { stroke: color, width: 0.35, dash: [1.6, 0.8] }));
    const size = Math.max(1, Math.min(2.2, (vertical ? b.maxX - b.minX : b.maxY - b.minY) * 0.6));
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    p.push(vertical ? T(cx + size * 0.35, cy, size, label, { anchor: 'middle', color, rotate: -90 }) : T(cx, cy + size * 0.35, size, label, { anchor: 'middle', color }));
  };
  for (const a of z.adhesive) zone(a.box, MAGENTA, a.id.endsWith('C') ? `ADHESIVE ${a.id}` : `ADHESIVE / PEEL-OFF · ${a.id}`, a.vertical);
  for (const g of z.target) zone(g.box, CYAN, `TARGET ${g.id}`, g.vertical);
  if (!z.adhesive.length && !z.target.length) p.push(T(t.pageW / 2, t.pageH / 2, 3.2, 'No adhesive on this page', { anchor: 'middle', color: MUTED }));
  return p;
}

/** Page 1 of the adhesive guide: what the colours mean, for the print shop. */
export function adhesiveLegendPrims(plan: ImportPlan, title: string, brand: string, credit: Attribution): Prim[] {
  const p: Prim[] = [
    T(14, 20, 6.4, 'ADHESIVE GUIDE · PEEL-AND-STICK', { bold: true }),
    T(14, 27, 3.4, clip(`${title} · ${brand}`, 90), { color: MUTED }),
    T(14, 36, 3.4, `Pages match the A4 home-print PDF one to one (${plan.totalPages} pages, A4, scale 1:1 — do not scale).`),
    T(14, 42, 3.4, `Margin ${plan.margin} mm · overlap ${plan.overlap} mm · zones are inset 1.5 mm from the trim and placement lines.`),
  ];
  p.push(box({ minX: 14, minY: 50, maxX: 40, maxY: 58 }, { stroke: MAGENTA, width: 0.35, dash: [1.6, 0.8] }), T(46, 55.5, 3.4, 'ADHESIVE / PEEL-OFF — kiss-cut adhesive on the FRONT of this strip (id = page + R/B/C).'));
  p.push(box({ minX: 14, minY: 62, maxX: 40, maxY: 70 }, { stroke: CYAN, width: 0.35, dash: [1.6, 0.8] }), T(46, 67.5, 3.4, 'TARGET — where that adhesive lands on the next page (same id). No adhesive here.'));
  p.push(T(14, 80, 3.4, 'R = right edge strip · B = bottom edge strip · C = corner where four pages meet.'));
  p.push(T(14, 86, 3.4, 'Assembly maps and single A4 pages carry no adhesive; their guide pages are left empty on purpose.', { color: MUTED }));
  p.push(T(14, 96, 3.4, 'წებოვანი ზონები (მაჟენტა) და სამიზნე ზონები (ცისფერი) ზუსტად ემთხვევა სახლში დასაბეჭდი PDF-ის გვერდებს.', { color: MUTED }));
  p.push(...attributionBlock(credit, 14, 274, 'both'));
  return p;
}
