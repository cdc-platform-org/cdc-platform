/**
 * Sewing pattern studio — PDF output from the sheet drawing: tiled home-print A4 and the full-size plotter sheet.
 * Exports: PdfFonts, hexRgb, drawPrims, renderPlotterPdf, renderTiledA4Pdf, MM_PT.
 * Every page carries the brand / creator / studio credit (attribution.ts) in a margin or a title block, never in the
 * pattern window.
 *
 * Fonts: Noto Sans Georgian files (Georgian + Latin subsets, same @fontsource package the template renderer uses), picked
 * per character so one line can mix Georgian and English. Vector throughout: nothing is rasterised, so the 1:1 scale is exact.
 */
import { chartPrims, type SizeChart } from './sizeChart';
import { DEFAULT_ATTRIBUTION, applyPdfAttribution, attributionBlock, attributionLine, type Attribution } from './attribution';
import fs from 'fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFFont, PDFPage, clip, closePath, degrees, endPath, lineTo, moveTo, popGraphicsState, pushGraphicsState, rgb } from 'pdf-lib';
import { primBBox, type Drawing, type Prim } from './drawing';
import { boxesIntersect, computeTiling, type Box, type Tiling } from './tiling';

export const MM_PT = 72 / 25.4;
const SUBSETS = ['georgian', 'latin', 'latin-ext', 'symbols'];

interface Face {
  font: PDFFont;
  covers: (cp: number) => boolean;
}

const fileCache = new Map<string, { bytes: Buffer; covers: (cp: number) => boolean }>();
function loadFile(subset: string, weight: 400 | 700) {
  const path = require.resolve(`@fontsource/noto-sans-georgian/files/noto-sans-georgian-${subset}-${weight}-normal.woff`);
  let entry = fileCache.get(path);
  if (!entry) {
    const bytes = fs.readFileSync(path);
    const parsed: any = fontkit.create(bytes);
    entry = { bytes, covers: (cp: number) => Boolean(parsed.hasGlyphForCodePoint(cp)) };
    fileCache.set(path, entry);
  }
  return entry;
}

export function hexRgb(hex: string) {
  const h = hex.replace('#', '');
  return rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
}

export class PdfFonts {
  private chains = new Map<number, Face[]>();
  constructor(private doc: PDFDocument) {
    doc.registerFontkit(fontkit);
  }

  private async chain(bold: boolean): Promise<Face[]> {
    const weight = bold ? 700 : 400;
    let c = this.chains.get(weight);
    if (!c) {
      c = [];
      for (const subset of SUBSETS) {
        const f = loadFile(subset, weight);
        c.push({ font: await this.doc.embedFont(f.bytes, { subset: true }), covers: f.covers });
      }
      this.chains.set(weight, c);
    }
    return c;
  }

  private runs(text: string, chain: Face[]): Array<{ text: string; font: PDFFont }> {
    const out: Array<{ text: string; font: PDFFont }> = [];
    for (const ch of text) {
      const cp = ch.codePointAt(0) as number;
      // Latin first for ASCII (the Georgian subset has no Latin), then the subsets in order.
      const face = chain.find((f) => f.covers(cp)) ?? chain[1];
      const last = out[out.length - 1];
      if (last && last.font === face.font) last.text += ch;
      else out.push({ text: ch, font: face.font });
    }
    return out;
  }

  async width(text: string, size: number, bold = false): Promise<number> {
    const chain = await this.chain(bold);
    return this.runs(text, chain).reduce((s, r) => s + r.font.widthOfTextAtSize(r.text, size), 0);
  }

  /** (x, y) = text start on the baseline in PDF points; rotate 90 reads upward. */
  async draw(page: PDFPage, text: string, x: number, y: number, size: number, color: string, bold = false, rotate: 0 | 90 = 0, opacity = 1): Promise<void> {
    const chain = await this.chain(bold);
    let cx = x;
    let cy = y;
    for (const r of this.runs(text, chain)) {
      page.drawText(r.text, { x: cx, y: cy, size, font: r.font, color: hexRgb(color), rotate: degrees(rotate), opacity });
      const w = r.font.widthOfTextAtSize(r.text, size);
      if (rotate === 90) cy += w;
      else cx += w;
    }
  }
}

interface Frame {
  // Sheet point (0,0) sits at this page position (mm from the page's top-left).
  ox: number;
  oy: number;
  pageHpt: number;
}

// Draws the primitives; anything outside the PDF page or the clip is simply not shown.
export async function drawPrims(page: PDFPage, fonts: PdfFonts, prims: Prim[], f: Frame, cull?: Box): Promise<void> {
  for (const p of prims) {
    if (cull && !boxesIntersect(primBBox(p), cull)) continue;
    const X = (x: number) => (f.ox + x) * MM_PT;
    const Y = (y: number) => f.pageHpt - (f.oy + y) * MM_PT;
    if (p.t === 'text') {
      const size = p.size * MM_PT;
      const w = await fonts.width(p.text, size, p.bold);
      if (p.rotate === -90) {
        const start = p.anchor === 'middle' ? Y(p.y) - w / 2 : p.anchor === 'end' ? Y(p.y) - w : Y(p.y);
        await fonts.draw(page, p.text, X(p.x), start, size, p.color, p.bold, 90, p.opacity ?? 1);
      } else {
        const start = p.anchor === 'middle' ? X(p.x) - w / 2 : p.anchor === 'end' ? X(p.x) - w : X(p.x);
        await fonts.draw(page, p.text, start, Y(p.y), size, p.color, p.bold, 0, p.opacity ?? 1);
      }
    } else if (p.t === 'rect') {
      page.drawRectangle({
        x: X(p.x),
        y: Y(p.y + p.h),
        width: p.w * MM_PT,
        height: p.h * MM_PT,
        borderColor: hexRgb(p.style.stroke),
        borderWidth: p.style.width * MM_PT,
        ...(p.style.fill ? { color: hexRgb(p.style.fill) } : {}),
      });
    } else {
      if (p.pts.length < 2) continue;
      const path = `${p.pts.map((q, i) => `${i ? 'L' : 'M'} ${q.x.toFixed(3)} ${q.y.toFixed(3)}`).join(' ')}${p.closed ? ' Z' : ''}`;
      page.drawSvgPath(path, {
        x: f.ox * MM_PT,
        y: f.pageHpt - f.oy * MM_PT,
        scale: MM_PT,
        borderColor: hexRgb(p.style.stroke),
        // drawSvgPath scales the whole path space, line width and dashes included: give them in mm, not points.
        borderWidth: p.style.width,
        borderDashArray: p.style.dash,
        borderLineCap: 1,
        ...(p.style.fill ? { color: hexRgb(p.style.fill) } : {}),
      });
    }
  }
}

function newDoc(title: string, brand: string, credit: Attribution) {
  return PDFDocument.create().then((doc) => {
    doc.setTitle(title);
    doc.setProducer('CDC Studio sewing pattern studio');
    applyPdfAttribution(doc, credit, `${brand} sewing pattern`);
    return doc;
  });
}

/** One page the size of the whole sheet (copy-shop / plotter roll), true 1:1. */
export async function renderPlotterPdf(d: Drawing, title: string, brand: string, credit: Attribution = DEFAULT_ATTRIBUTION): Promise<Buffer> {
  const doc = await newDoc(`${title} — plotter sheet`, brand, credit);
  const fonts = new PdfFonts(doc);
  const page = doc.addPage([d.w * MM_PT, d.h * MM_PT]);
  await drawPrims(page, fonts, d.prims, { ox: 0, oy: 0, pageHpt: d.h * MM_PT });
  // Credit block in the bottom-right corner of the sheet's 20 mm margin (layoutSheet keeps every piece out of it).
  await drawPrims(page, fonts, attributionBlock(credit, d.w - 4, d.h - 17, 'both', 'end', 1.1), { ox: 0, oy: 0, pageHpt: d.h * MM_PT });
  return Buffer.from(await doc.save());
}

const INK = '#111827';
const MUTED = '#6b7280';

async function assemblyMapPage(doc: PDFDocument, fonts: PdfFonts, t: Tiling, title: string, brand: string, sheet: { w: number; h: number }, credit: Attribution, chart?: SizeChart) {
  const page = doc.addPage([t.pageW * MM_PT, t.pageH * MM_PT]);
  const H = t.pageH * MM_PT;
  const prims: Prim[] = [];
  const text = (x: number, y: number, size: number, s: string, extra: Partial<Extract<Prim, { t: 'text' }>> = {}) => prims.push({ t: 'text', x, y, size, text: s, anchor: 'start', color: INK, ...extra });
  text(t.margin, t.margin + 7, 6.5, 'ASSEMBLY MAP · ასაწყობი რუკა', { bold: true });
  text(t.margin, t.margin + 13, 4, `${title} · ${brand}`, { color: MUTED });
  text(t.margin, t.margin + 18.5, 3.6, `${t.pages.length} pages · ${t.cols} × ${t.rows} grid · assembled ${(sheet.w / 10).toFixed(0)} × ${(sheet.h / 10).toFixed(0)} cm`, { color: MUTED });
  const scale = Math.min((t.pageW - 2 * t.margin) / (t.cols * t.stepX + t.overlap), (chart ? 78 : 150) / (t.rows * t.stepY + t.overlap));
  const gx = t.margin;
  const gy = t.margin + 26;
  for (const tile of t.tiles) {
    const x = gx + tile.col * t.stepX * scale;
    const y = gy + tile.row * t.stepY * scale;
    prims.push({ t: 'rect', x, y, w: t.winW * scale, h: t.winH * scale, style: { stroke: tile.number ? INK : '#d1d5db', width: 0.3, fill: tile.number ? '#ffffff' : '#f3f4f6' } });
    const fs = Math.min(9, t.winW * scale * 0.42);
    text(x + (t.winW * scale) / 2, y + (t.winH * scale) / 2 + fs * 0.35, fs, tile.number ? String(tile.number) : '–', { anchor: 'middle', color: tile.number ? INK : '#9ca3af', bold: true });
  }
  let ty = gy + (t.rows * t.stepY + t.overlap) * scale + 12;
  const steps = [
    'Print this PDF at 100% / Actual size (turn OFF "Fit to page"). Check the 5 cm ruler on every page.',
    'Cut each page along the outer border line. Overlapping pages share a 1 cm strip.',
    'Match the black diamonds in the corners and tape the pages together in the order shown on the map.',
    'Cut out your size, add nothing: seam allowances are already included.',
    'დაბეჭდეთ PDF 100%-ზე („Fit to page“ გამორთეთ). შეამოწმეთ 5 სმ სახაზავი ყველა გვერდზე.',
    'გვერდები მოჭერით გარე ხაზის გასწვრივ და შეაერთეთ შავი რომბების დამთხვევით რუკაზე მითითებული რიგით.',
    'გამოჭერით თქვენი ზომა — ნაკერის მარაგი უკვე შედის თარგში.',
  ];
  steps.forEach((s, i) => {
    // 190 mm of 3.6 mm text holds ~70 Georgian characters: wrap instead of running off the page.
    const lines: string[] = [];
    let cur = '';
    for (const w of `${i + 1}. ${s}`.split(' ')) {
      if (`${cur} ${w}`.trim().length > 68 && cur) {
        lines.push(cur);
        cur = `    ${w}`;
      } else cur = cur ? `${cur} ${w}` : w;
    }
    lines.push(cur);
    for (const l of lines) {
      text(t.margin, ty, chart ? 3.2 : 3.6, l, { color: INK });
      ty += chart ? 4.5 : 5.4;
    }
    ty += chart ? 0.8 : 1.6;
  });
  if (chart) {
    // The size chart sits on the assembly sheet itself, so it is the first thing printed with the pattern.
    const font = Math.min(3.2, Math.max(2.4, (t.pageH - t.margin - ty - 8) / (chart.rows.length * 1.45 + 6.5)));
    prims.push(...chartPrims(chart, t.margin, ty + 2, t.pageW - 2 * t.margin, { font }).prims);
  }
  // Credit line in the bottom margin (below the chart / steps, which stop at the margin).
  prims.push({ t: 'text', x: t.margin, y: t.pageH - t.margin / 2 + 1, size: 2.6, text: attributionLine(credit, 'tile'), anchor: 'start', color: MUTED });
  await drawPrims(page, fonts, prims, { ox: 0, oy: 0, pageHpt: H });
}

/** A4 home-print version: assembly map first, then one numbered tile per page. */
export async function renderTiledA4Pdf(d: Drawing, title: string, brand: string, chart?: SizeChart, credit: Attribution = DEFAULT_ATTRIBUTION): Promise<{ pdf: Buffer; tiling: Tiling }> {
  const boxes = d.prims.map(primBBox);
  const tiling = computeTiling(d.w, d.h, boxes);
  const doc = await newDoc(`${title} — A4 home print`, brand, credit);
  const fonts = new PdfFonts(doc);
  await assemblyMapPage(doc, fonts, tiling, title, brand, d, credit, chart);
  const total = tiling.pages.length;
  const byPos = new Map(tiling.tiles.map((x) => [`${x.col},${x.row}`, x]));
  for (const tile of tiling.pages) {
    const page = doc.addPage([tiling.pageW * MM_PT, tiling.pageH * MM_PT]);
    const H = tiling.pageH * MM_PT;
    const m = tiling.margin;
    // Faint page number behind the drawing.
    const numStr = String(tile.number);
    const big = 150;
    const w = await fonts.width(numStr, big, true);
    await fonts.draw(page, numStr, (tiling.pageW * MM_PT) / 2 - w / 2, H / 2 - big * 0.35, big, '#ececec', true);
    // Drawing, clipped to the window.
    page.pushOperators(pushGraphicsState(), moveTo(m * MM_PT, H - m * MM_PT), lineTo((m + tiling.winW) * MM_PT, H - m * MM_PT), lineTo((m + tiling.winW) * MM_PT, H - (m + tiling.winH) * MM_PT), lineTo(m * MM_PT, H - (m + tiling.winH) * MM_PT), closePath(), clip(), endPath());
    await drawPrims(page, fonts, d.prims, { ox: m - tile.x0, oy: m - tile.y0, pageHpt: H }, { minX: tile.x0, minY: tile.y0, maxX: tile.x0 + tiling.winW, maxY: tile.y0 + tiling.winH });
    page.pushOperators(popGraphicsState());

    // Trim border, corner alignment diamonds, neighbour hints, footer — in page coordinates.
    const p: Prim[] = [];
    p.push({ t: 'rect', x: m, y: m, w: tiling.winW, h: tiling.winH, style: { stroke: '#9ca3af', width: 0.2 } });
    for (const [cx, cy] of [[m, m], [m + tiling.winW, m], [m, m + tiling.winH], [m + tiling.winW, m + tiling.winH]]) {
      p.push({ t: 'poly', closed: true, pts: [{ x: cx, y: cy - 3 }, { x: cx + 3, y: cy }, { x: cx, y: cy + 3 }, { x: cx - 3, y: cy }], style: { stroke: INK, width: 0.2, fill: INK } });
    }
    const hint = (label: number | null | undefined, x: number, y: number, anchor: 'start' | 'middle' | 'end', vertical = false) => {
      if (label) p.push({ t: 'text', x, y, size: 3.2, text: `join · შეაერთე ${label}`, anchor, color: MUTED, ...(vertical ? { rotate: -90 as const } : {}) });
    };
    hint(byPos.get(`${tile.col},${tile.row - 1}`)?.number, tiling.pageW / 2, m - 3, 'middle');
    // Bottom hint right of centre: the left part of the bottom margin carries the credit line.
    hint(byPos.get(`${tile.col},${tile.row + 1}`)?.number, m + tiling.winW * 0.6, m + tiling.winH + 4.6, 'middle');
    hint(byPos.get(`${tile.col + 1},${tile.row}`)?.number, tiling.pageW - 4, tiling.pageH / 2, 'middle', true);
    hint(byPos.get(`${tile.col - 1},${tile.row}`)?.number, 6.5, tiling.pageH / 2, 'middle', true);
    const label = `${brand} · ${title}`;
    p.push({ t: 'text', x: m, y: tiling.pageH - 2.4, size: 3, text: `${label.length > 60 ? `${label.slice(0, 59)}…` : label} · Page ${tile.number}/${total} · Row ${tile.row + 1} Col ${tile.col + 1}`, anchor: 'start', color: MUTED });
    // Credit line inside the bottom margin, clear of the window (ends ~1.7 mm below it) and left of the ruler.
    p.push({ t: 'text', x: m, y: m + tiling.winH + 4.2, size: 2.2, text: attributionLine(credit, 'tile'), anchor: 'start', color: MUTED });
    // 50 mm scale ruler.
    const rx = tiling.pageW - m - 50;
    const ry = tiling.pageH - 5.4;
    p.push({ t: 'poly', closed: false, pts: [{ x: rx, y: ry }, { x: rx + 50, y: ry }], style: { stroke: INK, width: 0.3 } });
    for (let i = 0; i <= 5; i++) p.push({ t: 'poly', closed: false, pts: [{ x: rx + i * 10, y: ry - 1.4 }, { x: rx + i * 10, y: ry + 1.4 }], style: { stroke: INK, width: 0.3 } });
    p.push({ t: 'text', x: rx + 25, y: ry + 4, size: 2.6, text: '5 cm', anchor: 'middle', color: MUTED });
    await drawPrims(page, fonts, p, { ox: 0, oy: 0, pageHpt: H });
  }
  return { pdf: Buffer.from(await doc.save()), tiling };
}
