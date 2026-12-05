/**
 * CDC_Studio_Download_Access.pdf — the file an Etsy buyer downloads when a
 * bundle is too big for Etsy (more than 5 files, a file over 20 MB or over
 * 100 MB in total): premium English page with the product image, a thank-you
 * note, the unique portal link and a big clickable "CLICK HERE TO DOWNLOAD
 * YOUR FILES" button (a real PDF link annotation).
 * Exports: buildAccessPdf, ACCESS_PDF_NAME, AccessPdfInput.
 * English only (Helvetica; no Georgian glyphs exist in it by design).
 * Also used for other marketplaces (admin "წვდომის PDF-ის გენერატორი",
 * ./platformAccess.ts): `platformName` names the shop in the thank-you
 * header and help line, `unlock` = 'link' drops the order-number step.
 */
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFString, rgb, StandardFonts } from 'pdf-lib';
import { hasGeorgian } from '../../utils/georgianText';

export const ACCESS_PDF_NAME = 'CDC_Studio_Download_Access.pdf';

export interface AccessPdfInput {
  title: string;
  url: string;
  image?: Buffer | null;
  fileCount: number;
  totalMb: number;
  /** Marketplace shown to the buyer ("Thank you for your purchase on Gumroad!"); default Etsy wording. */
  platformName?: string | null;
  /** Optional custom thank-you line (English, ≤ 200 chars). */
  thankYouLine?: string | null;
  /** 'order' = the buyer unlocks with order number + email (default); 'link' = the link alone opens the page. */
  unlock?: 'order' | 'link';
}

export async function buildAccessPdf(input: AccessPdfInput): Promise<Buffer> {
  if ([input.title, input.url, input.platformName, input.thankYouLine].some((t) => hasGeorgian(t))) throw new Error('The access PDF must be English only.');
  const shop = input.platformName?.trim() || 'Etsy';
  const doc = await PDFDocument.create();
  doc.setTitle('CDC Studio — Download Access');
  doc.setCreator('CDC Studio');
  const page = doc.addPage([595.28, 841.89]); // A4
  const { width: W, height: H } = page.getSize();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const ink = rgb(0.12, 0.14, 0.16);
  const muted = rgb(0.42, 0.45, 0.5);
  const accent = rgb(0.36, 0.29, 0.86);

  page.drawRectangle({ x: 0, y: H - 110, width: W, height: 110, color: ink });
  page.drawText('CDC STUDIO DIGITAL DELIVERY', { x: 48, y: H - 52, size: 11, font: bold, color: rgb(0.78, 0.76, 1) });
  const heading = input.platformName?.trim() ? `Thank you for your purchase on ${shop}!` : 'Thank you for your purchase!';
  let hs = 24;
  while (hs > 14 && bold.widthOfTextAtSize(heading, hs) > W - 96) hs -= 1;
  page.drawText(heading, { x: 48, y: H - 84, size: hs, font: bold, color: rgb(1, 1, 1) });

  let y = H - 140;
  // The product image is decoration: an unreadable image never blocks the PDF.
  const jpg = input.image ? await sharp(input.image).resize(1000, 750, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer().catch(() => null) : null;
  if (jpg) {
    const img = await doc.embedJpg(jpg);
    const w = W - 96;
    const h = (w * 3) / 4;
    page.drawImage(img, { x: 48, y: y - h, width: w, height: h });
    y -= h + 28;
  }
  const title = input.title.length > 70 ? `${input.title.slice(0, 67)}...` : input.title;
  page.drawText(title, { x: 48, y, size: 15, font: bold, color: ink });
  y -= 22;
  const sizeNote = input.totalMb > 0 ? ` (${input.totalMb.toFixed(1)} MB, no compression)` : ' (no compression)';
  const lines = [
    ...wrap(input.thankYouLine?.trim().slice(0, 200) ?? '', regular, 10.5, W - 96),
    `We deliver all ${input.fileCount} original-quality file${input.fileCount === 1 ? '' : 's'}${sizeNote}`,
    'through your private CDC Studio download page.',
  ];
  for (const l of lines) {
    page.drawText(l, { x: 48, y, size: 10.5, font: regular, color: muted });
    y -= 15;
  }
  y -= 18;
  // The button: a filled rectangle + a URI link annotation over it.
  const bw = W - 96;
  const bh = 54;
  page.drawRectangle({ x: 48, y: y - bh, width: bw, height: bh, color: accent });
  const label = 'CLICK HERE TO DOWNLOAD YOUR FILES';
  page.drawText(label, { x: 48 + (bw - bold.widthOfTextAtSize(label, 16)) / 2, y: y - bh / 2 - 6, size: 16, font: bold, color: rgb(1, 1, 1) });
  const link = doc.context.register(
    doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [48, y - bh, 48 + bw, y], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(input.url) } })
  );
  page.node.set(PDFName.of('Annots'), doc.context.obj([link]));
  y -= bh + 22;
  page.drawText('Or copy this link into your browser:', { x: 48, y, size: 9.5, font: regular, color: muted });
  y -= 14;
  page.drawText(input.url, { x: 48, y, size: 9.5, font: bold, color: accent });
  y -= 26;
  const steps = [
    input.unlock === 'link' ? 'Open the link — your files are ready, no sign-in needed.' : `Enter your ${shop} order number and email once to unlock the page.`,
    'Download each file or the complete bundle (ZIP). Print at 100% scale.',
    `Questions? Message us on ${shop} — we reply quickly.`,
  ];
  for (const l of steps) {
    page.drawText(`•  ${l}`, { x: 48, y, size: 10, font: regular, color: ink });
    y -= 15;
  }
  page.drawText('CDC Studio · Personal use licence · cdc.org.ge', { x: 48, y: 36, size: 8, font: regular, color: muted });
  return Buffer.from(await doc.save());
}

// Greedy word wrap for one paragraph (Helvetica metrics); '' -> no lines.
function wrap(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, max: number): string[] {
  if (!text) return [];
  const out: string[] = [];
  let line = '';
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > max && line) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out.slice(0, 3);
}
