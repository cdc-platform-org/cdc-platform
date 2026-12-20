/**
 * Sewing pattern studio — "PDF import" kit: the tiled A4 home print, full-size plotter file, assembly maps, the optional
 * print-shop adhesive guide, the untouched originals and ready-to-use listing assets (EN/KA title, tags, descriptions,
 * A4 print instructions, CDC store draft, three listing images) in one ZIP, plus the ProductDraft for CDC publishing.
 * Exports: buildPdfImportKit, pdfImportKitToDraft, PdfImportKit, PdfImportKitInput.
 *
 * Deterministic (no AI call): tiling is tileUploadedPdf.ts, copy is listing.buildPdfImportListing, the ZIP layout and the
 * listing folder are shared with the photo flow (kit.addListingFolder). Stateless like the photo flow: the routes rebuild
 * the kit from the uploaded buffers on every call.
 */
import JSZip from 'jszip';
import { PDFDocument, degrees } from 'pdf-lib';
import { hasGeorgian } from '../../utils/georgianText';
import { AGENT_CATEGORIES } from '../productAgent/categories';
import type { ProductDraft } from '../productAgent/publish';
import { attributionLine, resolveAttribution } from './attribution';
import type { Prim } from './drawing';
import { addListingFolder, slugify } from './kit';
import { buildPdfImportListing, type PdfImportFacts, type PdfImportListing, type PdfImportMeta } from './listing';
import { toJpeg } from './mockups';
import { MM_PT } from './pdf';
import { GARMENT_LABELS } from './spec';
import { tileUploadedPdfs, type ImportOptions, type ImportResult, type SourceSheet, type UploadedPdf } from './tileUploadedPdf';

export interface PdfImportKitInput {
  files: UploadedPdf[];
  options?: ImportOptions;
  meta?: PdfImportMeta;
}

export interface PdfImportKit {
  result: ImportResult;
  listing: PdfImportListing;
  facts: PdfImportFacts;
  images: { cover: Buffer; printGuide: Buffer; contents: Buffer };
  texts: string[]; // every text rendered into the (English) listing images — Etsy guardrail input
  zip: Buffer;
  fileBase: string;
}

const INK = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';
const latin = (s: string | undefined | null) => (s && !hasGeorgian(s) ? s.trim() : '');

function wrapWords(s: string, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of s.split(/\s+/)) {
    if (cur && `${cur} ${w}`.length > max) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.slice(0, 4);
}

const uniqueName = (taken: Set<string>, name: string) => {
  let n = name;
  for (let i = 2; taken.has(n); i++) n = name.replace(/(\.pdf)?$/i, `-${i}$1`);
  taken.add(n);
  return n;
};

/** The three English listing images (cover with a preview of the first sheet, A4 print guide, what is included). */
async function listingImages(result: ImportResult, files: UploadedPdf[], nameEn: string, brandEn: string, facts: PdfImportFacts, creditEn: string) {
  const texts: string[] = [];
  const T = (x: number, y: number, size: number, text: string, extra: Partial<Extract<Prim, { t: 'text' }>> = {}): Prim => {
    texts.push(text);
    return { t: 'text', x, y, size, text, anchor: 'start', color: INK, ...extra };
  };
  const badge = (x: number, y: number, w: number, text: string): Prim[] => [{ t: 'rect', x, y, w, h: 12, style: { stroke: ACCENT, width: 0, fill: ACCENT } }, T(x + w / 2, y + 8, 6, text, { anchor: 'middle', color: '#ffffff', bold: true })];
  const { plan } = result;

  // 1) Cover: name + features on the left, the first pattern sheet (scaled-down preview) on a "paper" on the right.
  const cover: Prim[] = [];
  const lines = wrapWords(nameEn, 16);
  const size = Math.min(19, 150 / (Math.max(...lines.map((l) => l.length)) * 0.62));
  lines.forEach((l, i) => cover.push(T(22, 58 + i * size * 1.15, size, l, { bold: true })));
  const fy = 58 + lines.length * size * 1.15 + 6;
  cover.push(T(22, fy, 8, 'PDF Sewing Pattern', { color: ACCENT, bold: true }));
  if (brandEn) cover.push(T(22, fy + 12, 6.2, brandEn, { color: MUTED }));
  ['A4 home print at true 1:1 scale', 'Full-size copyshop / plotter file', `${facts.a4Pages} numbered A4 pages + assembly map`].forEach((s, i) => cover.push(T(22, fy + 30 + i * 11, 6, `+ ${s}`)));
  cover.push(...badge(22, 250, 120, 'INSTANT DOWNLOAD'));
  const first = plan.sheets.find((s) => s.mode !== 'blank');
  const preview = first ? previewBox(first) : null;
  if (preview) cover.push({ t: 'rect', x: preview.x - 3, y: preview.y - 3, w: preview.w + 6, h: preview.h + 6, style: { stroke: '#d1d5db', width: 0.6, fill: '#ffffff' } });
  const coverJpg = await toJpeg(cover, async (doc, page) => {
    if (!first || !preview) return;
    try {
      await drawPreview(doc, page, files[first.file - 1].buffer, first, preview);
    } catch {
      // A page pdf-lib cannot embed only loses its preview; the cover still carries the text.
    }
  });

  // 2) Print guide: the page grid of the biggest tiled sheet and the five steps.
  const big = plan.sheets.filter((s) => s.mode === 'tiled').sort((a, b) => b.wMm * b.hMm - a.wMm * a.hMm)[0];
  const guide: Prim[] = [T(20, 30, 14, 'Print at Home on A4', { bold: true })];
  if (big?.tiling) {
    const t = big.tiling;
    guide.push(T(20, 42, 6, `${plan.tilePages} pattern pages · biggest sheet ${t.cols} × ${t.rows} pages · numbered, with alignment diamonds`, { color: MUTED }));
    const k = Math.min(160 / (t.cols * t.stepX + t.overlap), 215 / (t.rows * t.stepY + t.overlap));
    guide.push({ t: 'rect', x: 24, y: 58, w: big.wMm * k, h: big.hMm * k, style: { stroke: ACCENT, width: 0.4, fill: '#eef2ff' } });
    for (const tile of t.tiles) {
      const x = 24 + tile.col * t.stepX * k;
      const y = 58 + tile.row * t.stepY * k;
      guide.push({ t: 'rect', x, y, w: t.winW * k, h: t.winH * k, style: { stroke: INK, width: 0.4 } });
      if (tile.number) guide.push(T(x + (t.winW * k) / 2, y + (t.winH * k) / 2 + 3, Math.min(11, t.winW * k * 0.4), String((big.firstPage ?? 0) + tile.number - 1), { anchor: 'middle', bold: true, color: ACCENT }));
    }
  } else guide.push(T(20, 42, 6, `Every sheet already fits A4: ${plan.tilePages} page(s), printed as they are`, { color: MUTED }));
  ['1. Print at 100% — "Actual size"', '2. Measure the 5 x 5 cm square', '3. Trim the left and top margins', '4. Match the diamonds and tape', '5. Cut your size and sew!'].forEach((s, i) => guide.push(T(205, 78 + i * 24, 8.5, s, { bold: i === 0 })));
  guide.push(...badge(205, 220, 150, 'A4 + PLOTTER FILES INCLUDED'));
  const guideJpg = await toJpeg(guide);

  // 3) What is included.
  const inc: Prim[] = [T(20, 34, 14, 'What You Get', { bold: true })];
  const rows = [
    `A4 home print PDF — ${plan.totalPages} pages (print check, ${plan.tilePages} pattern pages, ${plan.mapPages} assembly map${plan.mapPages === 1 ? '' : 's'})`,
    `Full-size plotter / copyshop PDF — ${facts.sheets} sheet${facts.sheets === 1 ? '' : 's'}, original page sizes at 1:1`,
    ...(plan.mapPages ? ['Assembly maps as a separate PDF'] : []),
    `Largest sheet ${(facts.largestMm.w / 10).toFixed(0)} x ${(facts.largestMm.h / 10).toFixed(0)} cm · overlap ${facts.overlap} mm`,
    'Print at 100% (Actual size) — never "Fit to page"',
  ];
  rows.forEach((s, i) => {
    inc.push({ t: 'rect', x: 22, y: 58 + i * 26, w: 8, h: 8, style: { stroke: ACCENT, width: 0.6 } });
    inc.push(T(38, 65 + i * 26, 7, s));
  });
  if (creditEn) inc.push(T(22, 280, 5.5, creditEn, { color: MUTED }));
  const contentsJpg = await toJpeg(inc);
  return { images: { cover: coverJpg, printGuide: guideJpg, contents: contentsJpg }, texts };
}

// Preview area on the 400 × 300 mm cover, in mm (top-left origin).
function previewBox(sheet: SourceSheet) {
  const k = Math.min(150 / sheet.wMm, 250 / sheet.hMm);
  const w = sheet.wMm * k;
  const h = sheet.hMm * k;
  return { x: 228 + (150 - w) / 2, y: 22 + (250 - h) / 2, w, h, k };
}

/** Draws one uploaded page scaled into the cover's preview box (a picture for the listing, not the 1:1 pattern). */
async function drawPreview(doc: PDFDocument, page: ReturnType<PDFDocument['addPage']>, buffer: Buffer, sheet: SourceSheet, box: ReturnType<typeof previewBox>) {
  const src = await PDFDocument.load(buffer, { updateMetadata: false });
  const sp = src.getPage(sheet.page - 1);
  const cb = sp.getCropBox();
  const emb = await doc.embedPage(sp, { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height });
  const k = box.k; // preview scale (pt per pt): a picture for the listing, never the printed pattern
  const X = box.x * MM_PT;
  const Y = page.getHeight() - (box.y + box.h) * MM_PT;
  const W0 = cb.width * k;
  const H0 = cb.height * k;
  const at: Record<number, [number, number]> = { 0: [X, Y], 90: [X, Y + W0], 180: [X + W0, Y + H0], 270: [X + H0, Y] };
  page.drawPage(emb, { x: at[sheet.rotation][0], y: at[sheet.rotation][1], xScale: k, yScale: k, rotate: degrees(-sheet.rotation) });
}

export async function buildPdfImportKit(input: PdfImportKitInput): Promise<PdfImportKit> {
  const meta = input.meta ?? {};
  const credit = resolveAttribution(meta.attribution);
  const label = meta.garment ? GARMENT_LABELS[meta.garment] : null;
  const firstName = input.files[0]?.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() ?? '';
  // Title printed on the PDFs (any script, PdfFonts renders Georgian) and the English name for the Etsy-facing images.
  const title = (meta.title?.trim() || meta.titleKa?.trim() || (label ? `${label.en} sewing pattern` : '') || firstName || 'Sewing pattern').slice(0, 120);
  const nameEn = (latin(meta.title) || (label ? `${label.en} Sewing Pattern` : '') || latin(firstName) || 'Sewing Pattern').slice(0, 80);
  const brand = (meta.brand?.trim() || credit.organization).slice(0, 40);
  const result = await tileUploadedPdfs(input.files, { ...input.options, title, brand, attribution: credit });
  const { plan } = result;
  const used = plan.sheets.filter((s) => s.mode !== 'blank');
  const largest = used.reduce((m, s) => (s.wMm * s.hMm > m.w * m.h ? { w: s.wMm, h: s.hMm } : m), { w: 0, h: 0 });
  const facts: PdfImportFacts = { files: plan.files, sheets: used.length, a4Pages: plan.tilePages, maps: plan.mapPages, overlap: plan.overlap, largestMm: largest };
  const listing = buildPdfImportListing({ ...meta, attribution: credit }, facts);
  const brandEn = latin(brand) || latin(credit.organization);
  const creditLine = attributionLine(credit, 'en');
  const { images, texts } = await listingImages(result, input.files, nameEn, brandEn, facts, latin(creditLine));

  const fileBase = slugify(`${brandEn}-${nameEn}`);
  const zip = new JSZip();
  zip.file(`${fileBase}_A4-home-print.pdf`, result.a4Pdf);
  zip.file(`${fileBase}_plotter-full-size.pdf`, result.plotterPdf);
  if (result.assemblyPdf) zip.file(`${fileBase}_assembly-maps.pdf`, result.assemblyPdf);
  // The print-shop guide only exists when the admin switched adhesive zones on.
  if (result.adhesivePdf) zip.file(`${fileBase}_A4-adhesive-guide.pdf`, result.adhesivePdf);
  const taken = new Set<string>();
  for (const f of result.originals) zip.file(`originals/${uniqueName(taken, f.name)}`, f.buffer);
  const draftJson = {
    category: 'SEWING_PATTERN',
    titleEn: listing.titleEn,
    titleKa: listing.titleKa,
    descriptionEn: listing.descriptionEn,
    descriptionKa: listing.descriptionKa,
    priceGel: listing.pricing.cdcGel,
    license: 'PERSONAL_USE',
    files: [`${fileBase}_A4-home-print.pdf`, `${fileBase}_plotter-full-size.pdf`, ...(result.assemblyPdf ? [`${fileBase}_assembly-maps.pdf`] : [])],
    attribution: credit,
  };
  addListingFolder(
    zip,
    listing,
    { '1-cover.jpg': images.cover, '2-print-guide.jpg': images.printGuide, '3-what-you-get.jpg': images.contents },
    { 'print-instructions-en.txt': listing.printEn.map((s, i) => `${i + 1}. ${s}`).join('\n'), 'print-instructions-ka.txt': listing.printKa.map((s, i) => `${i + 1}. ${s}`).join('\n'), 'cdc-store-draft.json': JSON.stringify(draftJson, null, 2) },
  );
  zip.file(
    'README.txt',
    [
      title,
      attributionLine(credit, 'tile'),
      '',
      `A4-home-print.pdf: page 1 = print check (5 x 5 cm square), then ${plan.tilePages} pattern pages at exact 1:1 scale${plan.mapPages ? ' and the assembly map(s)' : ''}. Print at 100% / Actual size.`,
      'plotter-full-size.pdf: cover sheet + every uploaded page unchanged, in its original size, for a copyshop / plotter (100%).',
      ...(result.assemblyPdf ? ['assembly-maps.pdf: the assembly maps on their own.'] : []),
      ...(result.adhesivePdf ? ['A4-adhesive-guide.pdf: print-shop guide, page for page with the home print: magenta = kiss-cut adhesive (peel-off) zones, cyan = matching target zones on the neighbouring page.'] : []),
      'originals/: the uploaded PDF files, byte for byte.',
      'etsy-listing/: title, tags, EN/KA descriptions, print instructions, price and images; cdc-store-draft.json for the CDC store.',
      '',
    ].join('\n'),
  );
  return { result, listing, facts, images, texts, zip: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }), fileBase };
}

/** The pending DigitalProduct the CDC store creates from an import kit (an admin still approves it). */
export function pdfImportKitToDraft(kit: PdfImportKit): ProductDraft {
  const { listing, images, result } = kit;
  const pdf = (buffer: Buffer, suffix: string) => ({ buffer, name: `${kit.fileBase}_${suffix}`, mimetype: 'application/pdf' });
  // Buyers get the home print, the plotter file and the maps; the adhesive guide is for print shops and stays in the ZIP.
  const files = [pdf(result.a4Pdf, 'A4-home-print.pdf'), pdf(result.plotterPdf, 'plotter-full-size.pdf'), ...(result.assemblyPdf ? [pdf(result.assemblyPdf, 'assembly-maps.pdf')] : [])];
  return {
    category: 'SEWING_PATTERN',
    titleKa: listing.titleKa,
    titleEn: listing.titleEn,
    descriptionKa: listing.descriptionKa,
    descriptionEn: listing.descriptionEn,
    priceGel: listing.pricing.cdcGel || AGENT_CATEGORIES.SEWING_PATTERN.defaultPriceGel,
    license: 'PERSONAL_USE',
    cover: images.cover,
    gallery: [images.printGuide, images.contents],
    files,
    etsy: {
      locale: 'en',
      cover: images.cover,
      gallery: [images.printGuide, images.contents],
      files: files.map((f) => ({ ...f, meta: { format: 'PDF' } })),
      texts: [listing.titleEn, ...kit.texts],
    },
  };
}
