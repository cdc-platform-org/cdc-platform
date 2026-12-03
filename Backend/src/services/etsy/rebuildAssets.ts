/**
 * "Etsy draft-ის განახლება" for products made BEFORE the English asset
 * stream existed: builds a locale-"en" asset set from what the product
 * already has, without regenerating any artwork.
 * Exports: rebuildEtsyAssets.
 *
 * Images: existing mockups that pass the non-Latin vision check, plus new
 * English slides (feature card + PRINTING & SIZE GUIDE). Files: the
 * product's files minus the bilingual size guide, Georgian-named and
 * "-KA-" files; a PDF whose only Georgian is on its first page (the old
 * coloring-book cover) keeps the rest of its pages. Nothing Georgian is kept.
 */
import { PDFDocument } from 'pdf-lib';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveProductFileDeliveryUrl } from '../marketplace/productFileDelivery';
import { finishEtsyAssets, EtsyAssetFile } from '../productAgent/formats/etsyAssets';
import { printFileSize } from '../productAgent/formats/printFileSize';
import { pairedPrintCopy } from '../productAgent/formats/printCopy';
import { uploadEtsyAssets } from '../productAgent/publish';
import { hasGeorgian } from '../../utils/georgianText';
import { EtsyGuardError, guardImagesVision, pdfHasGeorgian } from './guard';

async function download(url: string, fetchImpl: typeof fetch): Promise<Buffer> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function withoutFirstPage(pdf: Buffer): Promise<Buffer | null> {
  const src = await PDFDocument.load(pdf);
  if (src.getPageCount() < 2) return null;
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, src.getPageIndices().slice(1));
  pages.forEach((p) => out.addPage(p));
  return Buffer.from(await out.save());
}

const mime = (n: string) => (/\.pdf$/i.test(n) ? 'application/pdf' : /\.png$/i.test(n) ? 'image/png' : /\.zip$/i.test(n) ? 'application/zip' : 'application/octet-stream');

export async function rebuildEtsyAssets(productId: string, deps: { fetchImpl?: typeof fetch; visionCheck?: (img: Buffer) => Promise<boolean> } = {}): Promise<{ images: number; files: number; dropped: string[] }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const product = await prisma.digitalProduct.findUnique({ where: { id: productId } });
  if (!product) throw new Error('Product not found.');
  const latin = deps.visionCheck ?? (async (img: Buffer) => guardImagesVision([img]).then(() => true, (e) => (e instanceof EtsyGuardError && /არალათინური/.test(e.message) ? false : Promise.reject(e))));

  const mockups: Buffer[] = [];
  for (const url of [...product.previewImages, product.imageUrl].filter(Boolean)) {
    const img = await download(url, fetchImpl);
    if (await latin(img)) mockups.push(img);
    if (mockups.length === 6) break;
  }
  if (!mockups.length) throw new EtsyGuardError('ინგლისური ვერსიისთვის ქართული ტექსტის გარეშე სურათი ვერ მოიძებნა — პროდუქტი თავიდან უნდა დაგენერირდეს.');

  const dropped: string[] = [];
  const files: EtsyAssetFile[] = [];
  const sources = [{ url: product.fileUrl, name: product.fileName ?? 'file' }, ...((product.additionalFiles as { url: string; name: string }[] | null) ?? [])];
  for (const s of sources) {
    if (/^size-guide\.pdf$/i.test(s.name) || hasGeorgian(s.name) || /-KA-/.test(s.name)) {
      dropped.push(s.name);
      continue;
    }
    let buffer = await download(await resolveProductFileDeliveryUrl(s.url), fetchImpl);
    if (/\.pdf$/i.test(s.name) && (await pdfHasGeorgian(buffer))) {
      const rest = await withoutFirstPage(buffer);
      if (!rest || (await pdfHasGeorgian(rest))) {
        dropped.push(s.name);
        continue;
      }
      buffer = rest;
    }
    files.push({ buffer, name: s.name, mimetype: mime(s.name), meta: { format: s.name.split('.').pop()?.toUpperCase() ?? 'FILE' } });
  }
  if (!files.length) throw new EtsyGuardError('ინგლისური ვერსიისთვის ფაილი არ დარჩა (ყველა ქართულია) — პროდუქტი თავიდან უნდა დაგენერირდეს.');

  const title = (product.titleEn || '').replace(/^CDC Studio\s*[—-]\s*/i, '').split('|')[0].trim() || 'CDC Studio Digital Download';
  if (hasGeorgian(title)) throw new EtsyGuardError('პროდუქტის ინგლისური სათაური ქართულ ასოებს შეიცავს — ჯერ ის შეასწორე.');
  const sizeRows = files.slice(0, 9).map((f) => ({
    format: f.meta?.format ?? 'File',
    dimensions: printFileSize(f.name) ?? pairedPrintCopy(f.name.replace(/\.[\w]+$/, '').replace(/[_-]+/g, ' '), 60, 'en'),
    usage: 'Print at 100% scale on quality paper, or use as a digital file.',
  }));
  const assets = await finishEtsyAssets({
    title,
    mockups,
    sizes: sizeRows.slice(0, 6).map((r) => r.dimensions),
    sizeRows,
    files,
  });
  const manifest = await uploadEtsyAssets(assets);
  await prisma.digitalProduct.update({ where: { id: productId }, data: { etsyAssets: manifest as unknown as Prisma.InputJsonValue } });
  return { images: manifest.images.length, files: manifest.files.length, dropped };
}
