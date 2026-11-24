/**
 * Product agent — the ENGLISH-ONLY asset set for Etsy (locale "en"). The
 * Georgian store keeps its own images/files unchanged; this set is built
 * next to it and is the only thing the Etsy publisher may upload.
 * Exports: EtsyAssetFile, EtsyDraftAssets, EnSizeRow, enSizeGuidePdf, featureSlide,
 * finishEtsyAssets, assertEnglishOnly.
 *
 * Image 1: a clean mockup with no text. Slide 2: English feature card
 * ("300 DPI PNG • Printable • Instant Download" + sizes). Slide 3: the
 * premium "PRINTING & SIZE GUIDE" (also shipped as a PDF file). Every string
 * that goes into these renders is collected in `texts` and checked for
 * Georgian (utils/georgianText.ts) — a hit is a bug and throws.
 */
import sharp from 'sharp';
import { renderTemplatePdf } from '../template/renderPdf';
import { renderPdfPages } from '../files';
import { Layout, newTemplate } from '../generators/shared';
import type { DraftFile } from '../publish';
import { hasGeorgian } from '../../../utils/georgianText';

export interface EtsyAssetFile extends DraftFile {
  // What the buyer portal and the Etsy upload show for this file.
  meta?: { format: string; widthPx?: number; heightPx?: number; dpi?: number };
}

export interface EtsyDraftAssets {
  locale: 'en';
  cover: Buffer;
  gallery: Buffer[];
  files: EtsyAssetFile[];
  // Every text rendered into the en images/PDFs (guardrail input).
  texts: string[];
}

export interface EnSizeRow {
  format: string; // "2:3 ratio", "T-shirt front"
  dimensions: string; // "4800 × 7200 px · up to 16 × 24 in (40 × 60 cm)"
  usage: string; // "Premium matte photo paper 200 gsm+, frames 8×12 to 16×24 in"
}

export function assertEnglishOnly(texts: string[], where: string): void {
  const bad = texts.filter((t) => hasGeorgian(t));
  if (bad.length) throw new Error(`Georgian text in the English (Etsy) ${where}: "${bad[0].slice(0, 60)}"`);
}

const INK = '#1f2328';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';
const noImages = async (src: string): Promise<Buffer> => {
  throw new Error(`Unexpected image in a typeset page: ${src}`);
};

const DEFAULT_PRINT_STEPS = [
  'Download the files to a computer (not only to a phone).',
  'Open the file and choose Print. Set the scale to 100% / "Actual size" — turn OFF "Fit to page".',
  'Pick the paper size that matches the file, and the best print quality.',
  'For large sizes, use a local print shop or an online photo lab and send them the file as it is.',
];

/** Premium English-only A4 "PRINTING & SIZE GUIDE": Format / Dimensions / Recommended Paper & Usage + "How to Print at 100% Scale". */
export async function enSizeGuidePdf(title: string, rows: EnSizeRow[], steps: string[] = DEFAULT_PRINT_STEPS): Promise<{ pdf: Buffer; texts: string[] }> {
  const t = newTemplate(`${title} — Printing & Size Guide`, 'en', 210, 297);
  const L = new Layout('ensize');
  const texts: string[] = [title, 'PRINTING & SIZE GUIDE', ...rows.flatMap((r) => [r.format, r.dimensions, r.usage]), ...steps];
  assertEnglishOnly(texts, 'size guide');
  L.rect(0, 0, 210, 38, { fill: INK });
  L.text(16, 11, 178, 8, 'PRINTING & SIZE GUIDE', { fontSizePt: 11, fontWeight: 700, color: '#c7c2ff' });
  L.text(16, 20, 178, 12, title, { fontSizePt: 18, fontWeight: 700, color: '#ffffff' });
  let y = 50;
  L.text(16, y, 40, 6, 'FORMAT', { fontSizePt: 8, fontWeight: 700, color: MUTED });
  L.text(60, y, 62, 6, 'DIMENSIONS', { fontSizePt: 8, fontWeight: 700, color: MUTED });
  L.text(126, y, 68, 6, 'RECOMMENDED PAPER & USAGE', { fontSizePt: 8, fontWeight: 700, color: MUTED });
  y += 8;
  for (const r of rows.slice(0, 9)) {
    L.line(16, y - 2, 178, 0, '#e5e7eb', 0.3);
    L.text(16, y, 42, 14, r.format, { fontSizePt: 10, fontWeight: 700, color: INK });
    L.text(60, y, 62, 14, r.dimensions, { fontSizePt: 8.5, color: INK });
    L.text(126, y, 68, 14, r.usage, { fontSizePt: 8.5, color: MUTED });
    y += 17;
  }
  y += 4;
  L.rect(16, y, 178, 8 + steps.length * 11, { fill: '#f4f2ff', radiusMm: 3 });
  L.text(22, y + 3, 166, 7, 'HOW TO PRINT AT 100% SCALE', { fontSizePt: 10, fontWeight: 700, color: ACCENT });
  steps.forEach((s, i) => L.text(22, y + 12 + i * 11, 166, 10, `${i + 1}.  ${s}`, { fontSizePt: 9, color: INK }));
  L.text(16, 284, 178, 6, 'CDC Studio · Digital download · Personal use licence', { fontSizePt: 8, color: MUTED, align: 'center' });
  t.pages.push({ id: 'ensize', elements: L.elements });
  return { pdf: await renderTemplatePdf(t, noImages), texts };
}

async function pageImage(pdf: Buffer, bg = '#f4f2ee'): Promise<Buffer> {
  const [page] = await renderPdfPages(pdf, 1, 900);
  const meta = await sharp(page).metadata();
  const scale = Math.min(1100 / (meta.height ?? 1270), 1);
  const resized = await sharp(page).resize(Math.round((meta.width ?? 900) * scale), Math.round((meta.height ?? 1270) * scale)).png().toBuffer();
  const rm = await sharp(resized).metadata();
  return sharp({ create: { width: 1600, height: 1200, channels: 3, background: bg } })
    .composite([{ input: resized, left: Math.round((1600 - (rm.width ?? 0)) / 2), top: Math.round((1200 - (rm.height ?? 0)) / 2) }])
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** Slide 2: English feature card — headline, a badge line and up to 6 size lines, next to a mockup. */
export async function featureSlide(mockup: Buffer, headline: string, badge: string, sizes: string[]): Promise<{ image: Buffer; texts: string[] }> {
  const texts = [headline, badge, ...sizes];
  assertEnglishOnly(texts, 'feature slide');
  const t = newTemplate(headline, 'en', 320, 240);
  t.page.background = '#f7f5f0';
  const L = new Layout('feat');
  L.text(170, 30, 136, 30, headline, { fontSizePt: 22, fontWeight: 700, color: INK });
  L.rect(170, 70, 136, 14, { fill: INK, radiusMm: 7 });
  L.text(174, 73, 128, 8, badge, { fontSizePt: 10, fontWeight: 700, color: '#ffffff', align: 'center' });
  sizes.slice(0, 6).forEach((s, i) => L.text(172, 96 + i * 12, 134, 10, `•  ${s}`, { fontSizePt: 11, color: INK }));
  L.text(170, 222, 136, 8, 'Instant download · No physical item shipped', { fontSizePt: 9, color: MUTED });
  t.pages.push({ id: 'feat', elements: L.elements });
  const [base] = await renderPdfPages(await renderTemplatePdf(t, noImages), 1, 1600);
  const canvas = await sharp(base).resize(1600, 1200, { fit: 'fill' }).toBuffer();
  const pic = await sharp(mockup).resize(760, 1040, { fit: 'cover' }).jpeg({ quality: 90 }).toBuffer();
  const image = await sharp(canvas).composite([{ input: pic, left: 60, top: 80 }]).jpeg({ quality: 90 }).toBuffer();
  return { image, texts };
}

/**
 * Builds the Etsy set: cover = first text-free mockup; slide 2 = feature
 * card; slide 3 = size guide image; then the other mockups (max 10 images).
 * Files = the English print files + the size guide PDF.
 */
export async function finishEtsyAssets(input: {
  title: string; // English product title (no Georgian)
  mockups: Buffer[]; // text-free mockups, best first
  badge?: string;
  sizes: string[];
  sizeRows: EnSizeRow[];
  files: EtsyAssetFile[];
  extraTexts?: string[];
}): Promise<EtsyDraftAssets> {
  if (!input.mockups.length) throw new Error('No mockups for the Etsy images.');
  const slide = await featureSlide(input.mockups[1] ?? input.mockups[0], input.title, input.badge ?? '300 DPI • Printable • Instant Download', input.sizes);
  const guide = await enSizeGuidePdf(input.title, input.sizeRows);
  const files: EtsyAssetFile[] = [...input.files, { buffer: guide.pdf, name: 'Printing-and-Size-Guide.pdf', mimetype: 'application/pdf', meta: { format: 'PDF guide' } }];
  const texts = [input.title, ...slide.texts, ...guide.texts, ...files.map((f) => f.name), ...(input.extraTexts ?? [])];
  assertEnglishOnly(texts, 'assets');
  return {
    locale: 'en',
    cover: input.mockups[0],
    gallery: [slide.image, await pageImage(guide.pdf), ...input.mockups.slice(1)].slice(0, 9),
    files,
    texts,
  };
}
