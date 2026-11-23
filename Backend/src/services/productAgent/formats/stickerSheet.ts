/**
 * Product agent — die-cut stickers: white offset border + cut line around
 * each transparent sticker PNG, and printable sticker sheets (Letter + A4).
 * Exports: dieCut, stickerSheetLayout, SheetSlot, buildStickerSheetPdf.
 *
 * The offset is the sticker's own silhouette grown by STICKER.offsetPx
 * (blur + threshold of the alpha channel); the cut line is the ring just
 * outside it, drawn in magenta so cutting machines / print shops can pick
 * it out. Layout is a pure function so tests can check it.
 */
import sharp from 'sharp';
import { PDFDocument, rgb } from 'pdf-lib';
import { PAPER, PaperKey, STICKER } from './specs';

async function grow(alpha: Buffer, w: number, h: number, radius: number): Promise<Buffer> {
  // Blur spreads the mask outwards; a low threshold turns it back to a hard
  // edge roughly `radius` px further out.
  const r = await sharp(alpha, { raw: { width: w, height: h, channels: 1 } }).blur(Math.max(0.3, radius / 2)).raw().toBuffer({ resolveWithObject: true });
  const c = r.info.channels; // sharp may widen a 1-channel input
  const out = Buffer.alloc(w * h);
  for (let i = 0; i < out.length; i++) out[i] = r.data[i * c] > 12 ? 255 : 0;
  return out;
}

/** Sticker with white offset and a magenta cut line, on a transparent square canvas of STICKER.sizePx. */
export async function dieCut(stickerPng: Buffer, offsetPx = STICKER.offsetPx, linePx = STICKER.cutLinePx): Promise<Buffer> {
  const size = STICKER.sizePx;
  const pad = offsetPx + linePx + 4;
  const inner = size - 2 * pad;
  const art = await sharp(stickerPng).trim({ threshold: 1 }).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const canvas = await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: art, left: pad, top: pad }])
    .png()
    .toBuffer();
  const ar = await sharp(canvas).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const alpha = ar.info.channels === 1 ? ar.data : Buffer.from(Uint8Array.from({ length: size * size }, (_, i) => ar.data[i * ar.info.channels]));
  const offset = await grow(alpha, size, size, offsetPx);
  const outer = await grow(offset, size, size, linePx);
  const rgba = Buffer.alloc(size * size * 4);
  for (let p = 0; p < size * size; p++) {
    const i = p * 4;
    if (offset[p]) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = 255;
      rgba[i + 3] = 255;
    } else if (outer[p]) {
      rgba[i] = 236;
      rgba[i + 1] = 0;
      rgba[i + 2] = 140;
      rgba[i + 3] = 255;
    }
  }
  const base = await sharp(rgba, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer();
  return sharp(base).composite([{ input: canvas }]).withMetadata({ density: 300 }).png().toBuffer();
}

export interface SheetSlot {
  page: number;
  xIn: number;
  yIn: number;
  sizeIn: number;
}

/** Grid positions (inches from the top-left) for `count` stickers on one paper size; extra stickers flow to the next page. */
export function stickerSheetLayout(count: number, paper: PaperKey, sizeIn = STICKER.printSizeIn): { cols: number; rows: number; slots: SheetSlot[] } {
  const p = PAPER[paper];
  const usableW = p.wIn - 2 * STICKER.marginIn;
  const usableH = p.hIn - 2 * STICKER.marginIn;
  const cols = Math.max(1, Math.floor((usableW + STICKER.gapIn) / (sizeIn + STICKER.gapIn)));
  const rows = Math.max(1, Math.floor((usableH + STICKER.gapIn) / (sizeIn + STICKER.gapIn)));
  const perPage = cols * rows;
  const gridW = cols * sizeIn + (cols - 1) * STICKER.gapIn;
  const gridH = rows * sizeIn + (rows - 1) * STICKER.gapIn;
  const x0 = (p.wIn - gridW) / 2;
  const y0 = (p.hIn - gridH) / 2;
  const slots: SheetSlot[] = [];
  for (let i = 0; i < count; i++) {
    const k = i % perPage;
    slots.push({ page: Math.floor(i / perPage), xIn: x0 + (k % cols) * (sizeIn + STICKER.gapIn), yIn: y0 + Math.floor(k / cols) * (sizeIn + STICKER.gapIn), sizeIn });
  }
  return { cols, rows, slots };
}

/** Printable sheet PDF: die-cut stickers on Letter or A4 pages, plus a small print note. */
export async function buildStickerSheetPdf(dieCutPngs: Buffer[], paper: PaperKey, title: string): Promise<Buffer> {
  const p = PAPER[paper];
  const { slots } = stickerSheetLayout(dieCutPngs.length, paper);
  const doc = await PDFDocument.create();
  doc.setTitle(`${title} — ${p.id}`);
  doc.setCreator('CDC Studio');
  const pages = new Map<number, ReturnType<PDFDocument['addPage']>>();
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!pages.has(s.page)) {
      const page = doc.addPage([p.wPt, p.hPt]);
      page.drawText('Print at 100% (no scaling). Magenta line = cut line.', { x: 36, y: 18, size: 7, color: rgb(0.45, 0.45, 0.45) });
      pages.set(s.page, page);
    }
    const img = await doc.embedPng(dieCutPngs[i]);
    const size = s.sizeIn * 72;
    pages.get(s.page)!.drawImage(img, { x: s.xIn * 72, y: p.hPt - s.yIn * 72 - size, width: size, height: size });
  }
  return Buffer.from(await doc.save());
}
