/**
 * Sewing pattern studio — renders the 0-to-finish sewing guide as A4 pages (fabric & yardage table, notions checklist,
 * cutting notes, numbered steps with diagrams) in ONE language: the English instruction PDF has no Georgian text and the
 * Georgian one no English copy. Every page carries the credit line (attribution.ts) in its footer.
 * Exports: renderGuidePages.
 *
 * Text is wrapped by measuring the real embedded fonts (Georgian is wider than Latin), and a new page starts whenever
 * the cursor reaches the bottom margin, so any amount of admin-edited text still fits.
 */
import type { PDFDocument } from 'pdf-lib';
import type { Prim } from './drawing';
import type { SewingGuide } from './guide';
import { MM_PT, PdfFonts, drawPrims } from './pdf';
import { DIAGRAM_H, DIAGRAM_W, legendPrims, stepDiagram, stepKeyFor } from './stepDiagrams';
import { transformPrims } from './drawing';
import { sizeLabel } from './sizeChart';
import type { PatternSpec } from './types';

const COPY = {
  en: {
    head: 'SEW IT FROM SCRATCH',
    intro: 'A beginner-friendly 0-to-finish guide: fabric and yardage, notions and tools, cutting notes and numbered steps.',
    fabric: '1. FABRIC & YARDAGE',
    stretch: 'Stretch',
    yardage: (w: number) => `Yardage for ${w} cm wide fabric (35% layout allowance):`,
    cols: ['Size', 'm', 'yd'],
    notions: '2. NOTIONS & TOOLS CHECKLIST',
    cutting: '3. CUTTING LAYOUT & SEAM ALLOWANCE',
    steps: '4. STEP BY STEP (Step 1 to Finish)',
  },
  ka: {
    head: 'შეკერვა ნულიდან',
    intro: 'დამწყებთათვის გასაგები გზამკვლევი თავიდან ბოლომდე: ქსოვილი და მისი ხარჯი, ფურნიტურა და ხელსაწყოები, გამოჭრის შენიშვნები და გადანომრილი ნაბიჯები.',
    fabric: '1. ქსოვილი და ხარჯი',
    stretch: 'გაჭიმვა',
    yardage: (w: number) => `ქსოვილის ხარჯი ${w} სმ სიგანის ქსოვილზე (35% განლაგების მარაგით):`,
    cols: ['ზომა', 'მეტრი'],
    notions: '2. ფურნიტურა და ხელსაწყოები',
    cutting: '3. გამოჭრა და ნაკერის მარაგი',
    steps: '4. ნაბიჯ-ნაბიჯ (პირველი ნაბიჯიდან დასრულებამდე)',
  },
};

const INK = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';
const W = 210;
const H = 297;
const MX = 14;
const TOP = 22;
const BOTTOM = H - 16;

async function wrap(fonts: PdfFonts, text: string, size: number, maxW: number, bold = false): Promise<string[]> {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && (await fonts.width(next, size, bold)) > maxW) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    lines.push(cur);
  }
  return lines;
}

export async function renderGuidePages(doc: PDFDocument, fonts: PdfFonts, guide: SewingGuide, title: string, brand: string, spec: PatternSpec, lang: 'en' | 'ka' = 'en', creditLine = ''): Promise<number> {
  const L = COPY[lang];
  // One language per document; an admin edit that left the Georgian side empty falls back to the English text.
  const pick = (x: { en: string; ka: string }) => (lang === 'en' ? x.en : x.ka || x.en);
  const pages: Prim[][] = [];
  let prims: Prim[] = [];
  let y = TOP;
  const newPage = () => {
    prims = [];
    pages.push(prims);
    prims.push({ t: 'text', x: MX, y: 10, size: 3.2, text: `${title} · ${brand}`, anchor: 'start', color: MUTED });
    y = TOP;
  };
  const room = (h: number) => {
    if (y + h > BOTTOM) newPage();
  };
  const heading = (text: string, size = 5.6) => {
    room(size * 2.6);
    prims.push({ t: 'text', x: MX, y: y + size, size, text, anchor: 'start', color: ACCENT, bold: true });
    prims.push({ t: 'poly', pts: [{ x: MX, y: y + size + 1.6 }, { x: W - MX, y: y + size + 1.6 }], closed: false, style: { stroke: ACCENT, width: 0.25 } });
    y += size * 2.2;
  };
  const para = async (text: string, opts: { size?: number; color?: string; indent?: number; bold?: boolean; prefix?: string; box?: boolean } = {}) => {
    const size = opts.size ?? 3.5;
    const indent = opts.indent ?? 0;
    const lines = await wrap(fonts, text, size, W - 2 * MX - indent - (opts.prefix ? 6 : 0), opts.bold);
    const lh = size * 1.42;
    room(lh * Math.min(lines.length, 3));
    lines.forEach((l, i) => {
      room(lh);
      if (i === 0 && opts.box) prims.push({ t: 'rect', x: MX + indent, y: y + size * 0.15, w: size * 0.8, h: size * 0.8, style: { stroke: ACCENT, width: 0.3 } });
      if (i === 0 && opts.prefix) prims.push({ t: 'text', x: MX + indent, y: y + size, size, text: opts.prefix, anchor: 'start', color: ACCENT, bold: true });
      prims.push({ t: 'text', x: MX + indent + (opts.prefix ? 6 : 0), y: y + size, size, text: l, anchor: 'start', color: opts.color ?? INK, bold: opts.bold });
      y += lh;
    });
    y += size * 0.35;
  };

  newPage();
  prims.push({ t: 'text', x: MX, y: y + 6, size: 7.5, text: L.head, anchor: 'start', color: INK, bold: true });
  y += 12;
  await para(L.intro, { color: MUTED });
  y += 3;

  heading(L.fabric);
  for (const r of guide.fabric.recommended) await para(pick(r), { prefix: '•' });
  if (guide.fabric.stretch) await para(`${L.stretch}: ${pick(guide.fabric.stretch)}`, { prefix: '•' });
  y += 2;
  await para(L.yardage(guide.fabric.widthCm), { bold: true });
  const n = guide.fabric.yardage.length;
  const blocks = n > 8 ? 3 : n > 4 ? 2 : 1;
  const per = Math.ceil(n / blocks);
  const bw = (W - 2 * MX) / blocks;
  room(per * 5.2 + 8);
  const y0 = y;
  for (let b = 0; b < blocks; b++) {
    const bx = MX + b * bw;
    prims.push({ t: 'rect', x: bx, y: y0, w: bw - 4, h: 5.6, style: { stroke: '#e0e7ff', width: 0, fill: '#e0e7ff' } });
    for (const [i, h] of L.cols.entries()) prims.push({ t: 'text', x: bx + 1.4 + [0, 26, 40][i], y: y0 + 4, size: 3.2, text: h, anchor: 'start', color: ACCENT, bold: true });
    guide.fabric.yardage.slice(b * per, b * per + per).forEach((row, i) => {
      const ry = y0 + 5.6 + (i + 1) * 5.2 - 1.2;
      prims.push({ t: 'text', x: bx + 1.4, y: ry, size: 3.3, text: sizeLabel(row.size, lang), anchor: 'start', color: INK, bold: true });
      prims.push({ t: 'text', x: bx + 27.4, y: ry, size: 3.3, text: row.metres.toFixed(1), anchor: 'start', color: INK });
      // Georgian buyers work in metres only.
      if (lang === 'en') prims.push({ t: 'text', x: bx + 41.4, y: ry, size: 3.3, text: row.yards.toFixed(1), anchor: 'start', color: INK });
      prims.push({ t: 'poly', pts: [{ x: bx, y: ry + 1.4 }, { x: bx + bw - 4, y: ry + 1.4 }], closed: false, style: { stroke: '#e5e7eb', width: 0.12 } });
    });
  }
  y = y0 + 5.6 + per * 5.2 + 4;

  heading(L.notions);
  for (const x of guide.notions) await para(pick(x), { prefix: ' ', box: true });
  y += 2;
  heading(L.cutting);
  for (const x of guide.cutting) await para(pick(x), { prefix: '•' });
  y += 2;
  heading(L.steps);
  prims.push(...transformPrims(legendPrims(0, 0, lang), 1, MX, y + 3));
  y += 8;
  const textW = W - 2 * MX - 6 - DIAGRAM_W - 5;
  for (const [i, s] of guide.steps.entries()) {
    const key = stepKeyFor(s);
    const lines = await wrap(fonts, pick(s), 3.5, textW);
    const textH = lines.length * 3.5 * 1.42 + 2;
    const blockH = key ? Math.max(textH, DIAGRAM_H + 2) : textH;
    room(blockH);
    const y0 = y;
    prims.push({ t: 'text', x: MX, y: y0 + 3.5, size: 3.5, text: `${i + 1}.`, anchor: 'start', color: ACCENT, bold: true });
    let ty = y0;
    for (const l of lines) {
      prims.push({ t: 'text', x: MX + 6, y: ty + 3.5, size: 3.5, text: l, anchor: 'start', color: INK });
      ty += 3.5 * 1.42;
    }
    if (key) {
      const dx = W - MX - DIAGRAM_W;
      prims.push({ t: 'rect', x: dx, y: y0, w: DIAGRAM_W, h: DIAGRAM_H, style: { stroke: '#d1d5db', width: 0.2, fill: '#ffffff' } });
      prims.push(...transformPrims(stepDiagram(key, spec, lang), 1, dx, y0));
    }
    y = y0 + blockH + 2.5;
  }

  for (const [i, pagePrims] of pages.entries()) {
    const page = doc.addPage([W * MM_PT, H * MM_PT]);
    pagePrims.push({ t: 'text', x: W - MX, y: H - 8, size: 3, text: `${i + 1}/${pages.length}`, anchor: 'end', color: MUTED });
    if (creditLine) pagePrims.push({ t: 'text', x: MX, y: H - 8, size: 2.6, text: creditLine, anchor: 'start', color: MUTED });
    await drawPrims(page, fonts, pagePrims, { ox: 0, oy: 0, pageHpt: H * MM_PT });
  }
  return pages.length;
}
