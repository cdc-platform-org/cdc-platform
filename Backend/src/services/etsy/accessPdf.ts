/**
 * CDC_Studio_Download_Access.pdf — the file an Etsy buyer downloads when a
 * bundle is too big for Etsy (more than 5 files, a file over 20 MB or over
 * 100 MB in total): premium English page with the product image, a thank-you
 * note, the unique portal link and a big clickable "CLICK HERE TO DOWNLOAD
 * YOUR FILES" button (a real PDF link annotation).
 * Exports: buildAccessPdf, ACCESS_PDF_NAME.
 * English only (Helvetica; no Georgian glyphs exist in it by design).
 */
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFString, rgb, StandardFonts } from 'pdf-lib';
import { hasGeorgian } from '../../utils/georgianText';

export const ACCESS_PDF_NAME = 'CDC_Studio_Download_Access.pdf';

export async function buildAccessPdf(input: { title: string; url: string; image?: Buffer | null; fileCount: number; totalMb: number }): Promise<Buffer> {
  if (hasGeorgian(input.title) || hasGeorgian(input.url)) throw new Error('The access PDF must be English only.');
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
  page.drawText('Thank you for your purchase!', { x: 48, y: H - 84, size: 24, font: bold, color: rgb(1, 1, 1) });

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
  const lines = [
    `Your files are too large for Etsy's limits, so we deliver all ${input.fileCount} original-quality files`,
    `(${input.totalMb.toFixed(1)} MB, no compression) through your private CDC Studio download page.`,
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
  for (const l of ['Enter your Etsy order number and email once to unlock the page.', 'Download each file or the complete bundle (ZIP). Print at 100% scale.', 'Questions? Message us on Etsy — we reply quickly.']) {
    page.drawText(`•  ${l}`, { x: 48, y, size: 10, font: regular, color: ink });
    y -= 15;
  }
  page.drawText('CDC Studio · Personal use licence · cdc.org.ge', { x: 48, y: 36, size: 8, font: regular, color: muted });
  return Buffer.from(await doc.save());
}
