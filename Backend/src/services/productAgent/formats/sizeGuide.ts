/**
 * Product agent — typeset (never AI-drawn) pages: the bilingual size guide
 * shipped with print sets / POD files, its infographic preview, and the
 * listing cover with the product title.
 * Exports: SizeRow, sizeGuidePdf, sizeGuideInfographic, listingCover, textureCloseUp.
 *
 * Built with the product agent's own template renderer (template/renderPdf.ts,
 * Georgian-capable fonts), then rasterised with renderPdfPages for images.
 */
import sharp from 'sharp';
import { renderTemplatePdf } from '../template/renderPdf';
import { renderPdfPages } from '../files';
import { Layout, newTemplate } from '../generators/shared';

export interface SizeRow {
  label: string; // "2:3" / "T-shirt"
  pixels: string; // "4800 × 7200 px"
  sizesKa: string;
  sizesEn: string;
}

const INK = '#1f2328';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';

async function noImages(src: string): Promise<Buffer> {
  throw new Error(`Unexpected image in a typeset page: ${src}`);
}

/** A4 portrait page: title, "how to print" steps and the size table, Georgian above English. */
export async function sizeGuidePdf(title: string, rows: SizeRow[], notes: { ka: string[]; en: string[] }): Promise<Buffer> {
  const t = newTemplate(`${title} — size guide`, 'ka', 210, 297);
  const L = new Layout('size');
  L.rect(0, 0, 210, 14, { fill: ACCENT });
  L.text(14, 22, 182, 12, title, { fontSizePt: 18, fontWeight: 700, color: INK });
  L.text(14, 34, 182, 8, 'ზომების გზამკვლევი · Size guide · 300 DPI', { fontSizePt: 10, color: MUTED });
  let y = 48;
  L.text(14, y, 90, 6, 'ფორმატი / Format', { fontSizePt: 9, fontWeight: 700, color: MUTED });
  L.text(60, y, 40, 6, 'პიქსელი / Pixels', { fontSizePt: 9, fontWeight: 700, color: MUTED });
  L.text(102, y, 94, 6, 'დასაბეჭდი ზომები / Print sizes', { fontSizePt: 9, fontWeight: 700, color: MUTED });
  y += 8;
  for (const r of rows) {
    L.line(14, y - 1.5, 182, 0, '#e5e7eb', 0.3);
    L.text(14, y, 44, 12, r.label, { fontSizePt: 11, fontWeight: 700, color: INK });
    L.text(60, y, 40, 12, r.pixels, { fontSizePt: 9, color: INK });
    // Allow up to three wrapped lines per language for the full frame-size list.
    const cellHeight = Math.max(r.sizesKa.length, r.sizesEn.length) > 75 ? 13 : 8;
    L.text(102, y, 94, cellHeight, r.sizesKa, { fontSizePt: 8.5, color: INK });
    L.text(102, y + cellHeight, 94, cellHeight, r.sizesEn, { fontSizePt: 8.5, color: MUTED });
    y += 2 * cellHeight + 2;
  }
  y += 4;
  L.text(14, y, 182, 7, 'როგორ დავბეჭდოთ · How to print', { fontSizePt: 11, fontWeight: 700, color: INK });
  y += 9;
  for (let i = 0; i < Math.max(notes.ka.length, notes.en.length); i++) {
    if (notes.ka[i]) L.text(14, y, 182, 6, `${i + 1}. ${notes.ka[i]}`, { fontSizePt: 9, color: INK });
    if (notes.en[i]) L.text(14, y + 5.5, 182, 6, `   ${notes.en[i]}`, { fontSizePt: 8.5, color: MUTED });
    y += 13;
  }
  L.text(14, 284, 182, 6, 'CDC Studio · cdc.org.ge', { fontSizePt: 8, color: MUTED, align: 'center' });
  t.pages.push({ id: 'size-guide', elements: L.elements });
  return renderTemplatePdf(t, noImages);
}

/** The size guide as a 4:3 store-gallery image. */
export async function sizeGuideInfographic(pdf: Buffer): Promise<Buffer> {
  const [page] = await renderPdfPages(pdf, 1, 900);
  const meta = await sharp(page).metadata();
  const scale = Math.min(1100 / (meta.height ?? 1270), 1);
  const resized = await sharp(page).resize(Math.round((meta.width ?? 900) * scale), Math.round((meta.height ?? 1270) * scale)).png().toBuffer();
  const rm = await sharp(resized).metadata();
  return sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#f4f2ee' } })
    .composite([{ input: resized, left: Math.round((1600 - (rm.width ?? 0)) / 2), top: Math.round((1200 - (rm.height ?? 0)) / 2) }])
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** Listing cover 1600×1200: up to three artworks on a soft background with the typeset title and a format line. */
export async function listingCover(arts: Buffer[], title: string, subtitle: string, background = '#f4f1ea'): Promise<Buffer> {
  const t = newTemplate(title, 'ka', 320, 240);
  t.page.background = background;
  const L = new Layout('cover');
  L.text(16, 186, 288, 22, title, { fontSizePt: 26, fontWeight: 700, color: INK, align: 'center' });
  L.text(16, 212, 288, 10, subtitle, { fontSizePt: 12, color: ACCENT, align: 'center' });
  t.pages.push({ id: 'cover', elements: L.elements });
  const [base] = await renderPdfPages(await renderTemplatePdf(t, noImages), 1, 1600);
  const canvas = await sharp(base).resize(1600, 1200, { fit: 'fill' }).toBuffer();
  const shown = arts.slice(0, 3);
  const slotH = 820;
  const gap = 36;
  const metas = await Promise.all(shown.map((a) => sharp(a).metadata()));
  const widths = metas.map((m) => Math.round(slotH * ((m.width ?? 1) / (m.height ?? 1))));
  let scale = 1;
  const total = widths.reduce((s, w) => s + w, 0) + gap * (shown.length - 1);
  if (total > 1480) scale = 1480 / total;
  let x = Math.round((1600 - total * scale) / 2);
  const layers: sharp.OverlayOptions[] = [];
  for (let i = 0; i < shown.length; i++) {
    const w = Math.round(widths[i] * scale);
    const h = Math.round(slotH * scale);
    const img = await sharp(shown[i]).flatten({ background: '#ffffff' }).resize(w, h, { fit: 'cover' }).png().toBuffer();
    const shadow = await sharp({ create: { width: w + 40, height: h + 40, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from(`<svg width="${w + 40}" height="${h + 40}" xmlns="http://www.w3.org/2000/svg"><rect x="20" y="24" width="${w}" height="${h}" fill="rgba(0,0,0,0.25)"/></svg>`) }])
      .blur(10)
      .png()
      .toBuffer();
    layers.push({ input: shadow, left: x - 20, top: 60 - 20 });
    layers.push({ input: img, left: x, top: 60 });
    x += w + Math.round(gap * scale);
  }
  return sharp(canvas).composite(layers).jpeg({ quality: 90 }).toBuffer();
}

/** A 100% detail crop from the middle of an artwork, as a 4:3 gallery image ("texture close-up"). */
export async function textureCloseUp(art: Buffer): Promise<Buffer> {
  const m = await sharp(art).metadata();
  const w = Math.round((m.width ?? 2048) * 0.42);
  const h = Math.round(w * 0.75);
  return sharp(art)
    .extract({ left: Math.round(((m.width ?? 2048) - w) / 2), top: Math.round(((m.height ?? 2048) - h) / 2), width: w, height: h })
    .resize(1600, 1200, { kernel: 'lanczos3' })
    .sharpen({ sigma: 0.6 })
    .jpeg({ quality: 90 })
    .toBuffer();
}
