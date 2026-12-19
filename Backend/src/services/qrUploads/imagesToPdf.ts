/**
 * Service (qrUploads). Photos -> PDF for the QR generator: turns uploaded photos into one PDF, one photo per page, in the order given.
 * Exports: buildPdfWithPages, buildPdfFromImages, cleanPdfTitle, PdfImageError, PDF_IMAGE_MAX_EDGE_PX, acquirePdfBuildSlot.
 * HTTP, tier limits (how many photos), storage and the QR short link: routes/qrUploads.ts (POST /api/qr-uploads/images-to-pdf).
 *
 * Every photo is decoded and re-encoded here, never embedded as uploaded: that turns it to the right way up (EXIF orientation), drops
 * its metadata (GPS position, camera serial: a phone photo carries them and the PDF is public), flattens transparency onto white,
 * and shrinks it to PDF_IMAGE_MAX_EDGE_PX, which keeps a 30-page PDF at a few MB while staying sharp on a phone and on A4.
 * A page is the photo's own shape (long edge = A4's long edge), so nothing is stretched, cropped or letterboxed.
 * Memory: one decoded photo can be large even from a small file (an interlaced 16-bit PNG, a lossless WebP), so the pixel count is capped,
 * each decode has a time limit, and the whole process runs at most PDF_MAX_PARALLEL_BUILDS builds at once (acquirePdfBuildSlot; the
 * route takes a slot before it reads the upload, so waiting requests do not hold their photos in memory either).
 * buildPdfWithPages also hands back the cleaned page JPEGs: the route stores them as the photo viewer's pages (qrViewer.ts), so the
 * QR opens the photos in the browser and the PDF is only a secondary download.
 */
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';

/** Longest edge of a photo inside the PDF: about 190 dpi on A4, plenty for a phone screen and for printing. */
export const PDF_IMAGE_MAX_EDGE_PX = 1600;
const JPEG_QUALITY = 78;
/** A4 long edge in PDF points; every page's long edge gets this length. */
const PAGE_LONG_EDGE_PT = 842;
/** Refuses decompression bombs (a tiny file that claims a huge canvas). 50 MP covers phone cameras' normal output; the browser
 *  shrinks anything big to 2400 px before upload anyway (Frontend qrPdfImages.ts). */
const MAX_INPUT_PIXELS = 50_000_000;
const DECODE_TIMEOUT_SECONDS = 30;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
export const PDF_MAX_PARALLEL_BUILDS = 2;
/** Requests waiting for a build slot; more than this get "busy, try again" instead of piling up. */
export const PDF_MAX_WAITING_BUILDS = 10;

let activeBuilds = 0;
const waitingBuilds: (() => void)[] = [];

/**
 * Waits for one of the process-wide build slots. Resolves with the function that gives the slot back (call it exactly once; extra
 * calls do nothing), or null when too many requests are already waiting.
 */
export async function acquirePdfBuildSlot(): Promise<(() => void) | null> {
  if (activeBuilds >= PDF_MAX_PARALLEL_BUILDS) {
    if (waitingBuilds.length >= PDF_MAX_WAITING_BUILDS) return null;
    // The slot is handed over directly by release() below, so activeBuilds already counts it.
    await new Promise<void>((resolve) => waitingBuilds.push(resolve));
  } else {
    activeBuilds++;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = waitingBuilds.shift();
    if (next) next(); else activeBuilds--;
  };
}
const MAX_TITLE_LENGTH = 120;

/** A photo that is not a readable PNG, JPEG or WebP; `index` is its 0-based position in the upload. */
export class PdfImageError extends Error {
  constructor(public readonly index: number) {
    super(`Photo ${index + 1} could not be read.`);
    this.name = 'PdfImageError';
  }
}

/**
 * The optional document title (shown in the browser tab when the PDF opens): plain text, at most 120 characters. Control and
 * bidirectional-override characters are dropped (they can disguise text); null when nothing is left.
 */
export function cleanPdfTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? Array.from(cleaned).slice(0, MAX_TITLE_LENGTH).join('').trim() : null;
}

async function toPageJpeg(buffer: Buffer, index: number): Promise<{ jpeg: Buffer; width: number; height: number }> {
  try {
    const options = { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS, pages: 1 } as const;
    // libvips picks its decoder from the bytes on its own: only the three photo formats the route sniffed may reach the pipeline.
    const { format } = await sharp(buffer, options).metadata();
    if (!format || !ALLOWED_FORMATS.has(format)) throw new Error('format');
    // pages: 1 = only the first frame of an animated WebP/PNG. rotate() with no angle applies the EXIF orientation; sharp writes
    // no metadata unless asked (withMetadata), so the EXIF block is gone from the output.
    const { data, info } = await sharp(buffer, options)
      .timeout({ seconds: DECODE_TIMEOUT_SECONDS })
      .rotate()
      .resize({ width: PDF_IMAGE_MAX_EDGE_PX, height: PDF_IMAGE_MAX_EDGE_PX, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { jpeg: data, width: info.width, height: info.height };
  } catch {
    throw new PdfImageError(index);
  }
}

/** One cleaned page: upright, no metadata, white instead of transparency, long edge at most PDF_IMAGE_MAX_EDGE_PX. */
export type PdfPageImage = { jpeg: Buffer; width: number; height: number };

/**
 * One page per photo, in the given order, plus the page JPEGs (same order). Photos are decoded one at a time so memory stays at one
 * decoded photo, not thirty (the compressed JPEGs are kept). Throws PdfImageError (with the photo's index) when a photo cannot be decoded.
 */
export async function buildPdfWithPages(images: Buffer[], options: { title?: string | null } = {}): Promise<{ pdf: Buffer; pages: PdfPageImage[] }> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(options.title || 'CDC PDF', { showInWindowTitleBar: true });
  pdf.setCreator('CDC QR generator');
  pdf.setProducer('CDC');
  const pages: PdfPageImage[] = [];
  for (let i = 0; i < images.length; i++) {
    const page = await toPageJpeg(images[i], i);
    pages.push(page);
    const { jpeg, width, height } = page;
    const scale = PAGE_LONG_EDGE_PT / Math.max(width, height);
    const pageWidth = Math.round(width * scale * 100) / 100;
    const pageHeight = Math.round(height * scale * 100) / 100;
    const embedded = await pdf.embedJpg(jpeg);
    pdf.addPage([pageWidth, pageHeight]).drawImage(embedded, { x: 0, y: 0, width: pageWidth, height: pageHeight });
  }
  return { pdf: Buffer.from(await pdf.save({ useObjectStreams: true })), pages };
}

/** The PDF alone (see buildPdfWithPages). */
export async function buildPdfFromImages(images: Buffer[], options: { title?: string | null } = {}): Promise<Buffer> {
  return (await buildPdfWithPages(images, options)).pdf;
}
