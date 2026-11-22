/**
 * Product agent — coloring books: line-art cleanup, print PDFs (Letter +
 * A4) and the cost/time estimate shown before a run.
 * Exports: COLORING_PAGES, clampPageCount, coloringBookEstimate, cleanLineArt,
 * buildColoringPdf, ColoringEstimate.
 *
 * Pages are drawn by gpt-image-2 (medium quality, 1024×1536 — line art is
 * upscaled after a hard threshold, so higher quality buys nothing) and
 * cleaned to pure black on white. The image tier is limited to ~3 requests
 * a minute (AI gateway), which sets the time estimate.
 */
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { AZURE_IMAGE_RPM } from '../../../utils/env';
import { PAPER, PaperKey } from './specs';

export const COLORING_PAGES = { min: 10, max: 50, default: 30 };

export function clampPageCount(n: unknown): number {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(COLORING_PAGES.max, Math.max(COLORING_PAGES.min, v)) : COLORING_PAGES.default;
}

// gpt-image-2 medium 1024×1536 ≈ 1,600 output tokens at $30/M; QA is one
// vision call (~$0.003) and about one page in five is regenerated.
const PAGE_IMAGE_USD = Number(process.env.PRODUCT_AGENT_LINEART_PAGE_USD) || 0.05;
const QA_USD = 0.003;
const REGEN_SHARE = 0.2;
const COVER_USD = 0.4; // one high-quality colour cover
const BRIEF_USD = 0.04;

export interface ColoringEstimate {
  pages: number;
  images: number;
  minutes: number;
  usd: number;
}

export function coloringBookEstimate(pageCount: number, imageRpm = AZURE_IMAGE_RPM): ColoringEstimate {
  const pages = clampPageCount(pageCount);
  const images = Math.ceil(pages * (1 + REGEN_SHARE)) + 1;
  const workingRpm = Math.max(1, Math.floor(imageRpm * 0.85));
  // Each image also takes ~40 s to render, so never faster than that.
  const minutes = Math.ceil(Math.max(images / workingRpm, (images * 40) / 60));
  const usd = Math.round((pages * (PAGE_IMAGE_USD + QA_USD) * (1 + REGEN_SHARE) + COVER_USD + BRIEF_USD) * 100) / 100;
  return { pages, images, minutes, usd };
}

/** Grey/anti-aliased line art -> pure black lines on white, upscaled for print. */
export async function cleanLineArt(png: Buffer, widthPx: number, heightPx: number): Promise<Buffer> {
  return sharp(png)
    .flatten({ background: '#ffffff' })
    .grayscale()
    .resize(widthPx, heightPx, { fit: 'contain', background: '#ffffff', kernel: 'lanczos3' })
    .median(3)
    .threshold(170)
    .withMetadata({ density: 300 })
    .png({ compressionLevel: 9, palette: true, colours: 2 })
    .toBuffer();
}

/** One page per line-art image (cover first if given), fitted inside a 0.5 in margin. */
export async function buildColoringPdf(pages: Buffer[], paper: PaperKey, title: string, cover?: Buffer): Promise<Buffer> {
  const p = PAPER[paper];
  const doc = await PDFDocument.create();
  doc.setTitle(`${title} — ${p.id}`);
  doc.setCreator('CDC Studio');
  const margin = 36;
  for (const img of cover ? [cover, ...pages] : pages) {
    const isCover = cover !== undefined && img === cover;
    const embedded = isCover ? await doc.embedJpg(await sharp(img).jpeg({ quality: 90 }).toBuffer()) : await doc.embedPng(img);
    const page = doc.addPage([p.wPt, p.hPt]);
    const boxW = isCover ? p.wPt : p.wPt - 2 * margin;
    const boxH = isCover ? p.hPt : p.hPt - 2 * margin;
    const scale = isCover ? Math.max(boxW / embedded.width, boxH / embedded.height) : Math.min(boxW / embedded.width, boxH / embedded.height);
    const w = embedded.width * scale;
    const h = embedded.height * scale;
    page.drawImage(embedded, { x: (p.wPt - w) / 2, y: (p.hPt - h) / 2, width: w, height: h });
  }
  return Buffer.from(await doc.save());
}
