/**
 * Sewing pattern studio — "PDF import" mode: one or more existing digital sewing patterns (any page size: A4, A0, plotter
 * roll, mixed) become a home-print A4 PDF at exact 1:1 scale, assembly maps, a full-size plotter PDF and (optionally) a
 * print-shop adhesive guide.
 * Exports: UploadedPdf, ImportOptions, SheetMode, SourceSheet, ImportPlan, ImportResult, PDF_IMPORT_LIMITS, PdfImportError,
 *          ptToMm, loadUploadedPdfs, planImport, probeSheets, inspectUploadedPdfs, tileUploadedPdfs.
 *
 * Every problem with an upload becomes a PdfImportError that names the file (and page) and says what to do, so the admin
 * never sees a bare "could not read": empty upload, not a PDF, encrypted, damaged, a page whose drawing cannot be copied.
 *
 * Grid / overlap maths is tiling.ts (computeTiling), the same as for generated patterns. An uploaded page has no vector
 * boxes, so the whole sheet is passed as one box and no window is ever skipped. Each tile embeds the source page once as
 * a form XObject at scale 1 and clips it to the print window — nothing is rasterised, scaled or fitted. Pages that already
 * fit A4 stay one page. The uploaded files are returned byte-for-byte (`originals`); the plotter file is an A4 cover sheet
 * with the credit followed by every uploaded page copied unchanged (same size, same content, rotation kept). Page furniture (marks, maps, overview, adhesive zones) is uploadedPdfPages.ts; listing + ZIP is
 * pdfImportKit.ts.
 */
import { PDFArray, PDFDocument, PDFEmbeddedPage, PDFPage, clip, closePath, degrees, endPath, lineTo, moveTo, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { applyPdfAttribution, resolveAttribution, type Attribution } from './attribution';
import { MM_PT, PdfFonts, drawPrims } from './pdf';
import { A4, computeTiling, type Tiling } from './tiling';
import { adhesiveLegendPrims, adhesivePrims, assemblyMapPrims, overviewPrims, plotterCoverPrims, tileMarks, type TileRef } from './uploadedPdfPages';

export const ptToMm = (pt: number): number => (pt * 25.4) / 72;

export const PDF_IMPORT_LIMITS = { maxFiles: 8, maxFileBytes: 25 * 1024 * 1024, maxTotalBytes: 60 * 1024 * 1024, maxSheets: 60, maxTilePages: 400 };

/** A problem with the uploaded files: the message is safe to show to the admin (HTTP 400). */
export class PdfImportError extends Error {}

export interface UploadedPdf {
  name: string;
  buffer: Buffer;
}

export interface ImportOptions {
  margin?: number; // mm of blank paper around the print window (default 10)
  overlap?: number; // mm shared by neighbouring tiles (default 10)
  adhesiveZones?: boolean; // also build the print-shop peel-and-stick guide (default false)
}

// tiled = split into A4 windows · single = fits inside one A4 window · passthrough = an A4 page, printed as is · blank = no content
export type SheetMode = 'tiled' | 'single' | 'passthrough' | 'blank';

export interface SourceSheet {
  file: number; // 1-based file index
  fileName: string;
  page: number; // 1-based page index inside the file
  wMm: number; // displayed size (crop box, /Rotate applied)
  hMm: number;
  rotation: 0 | 90 | 180 | 270;
  mode: SheetMode;
  tiling: Tiling | null; // null for blank pages
  firstPage: number | null; // PDF page number of the sheet's first tile in the home-print file
}

export interface ImportPlan {
  margin: number;
  overlap: number;
  files: number;
  sheets: SourceSheet[];
  tilePages: number;
  mapPages: number;
  totalPages: number; // print check + tiles + assembly maps
}

export interface ImportResult {
  plan: ImportPlan;
  a4Pdf: Buffer;
  plotterPdf: Buffer; // A4 cover (title, sheet list, credit) + every uploaded page copied 1:1, unchanged
  assemblyPdf: Buffer | null; // the assembly maps on their own (null when no sheet needed tiling)
  adhesivePdf: Buffer | null; // only when adhesiveZones is on
  originals: UploadedPdf[];
}

interface LoadedPdf {
  name: string;
  buffer: Buffer;
  doc: PDFDocument;
}

const EPS = 0.5; // mm: "A4" PDFs are 595.28 × 841.89 pt; anything within half a millimetre still counts as A4
const safeName = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]+/g, '_').trim().slice(0, 80) || 'pattern.pdf';
const clampNum = (n: unknown, lo: number, hi: number, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
// A library error's own words, shortened, for the admin-facing message (no stack, no paths).
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').replace(/[A-Za-z]:\\[^ ]+|\/[^ ]+\/[^ ]+/g, '').trim().slice(0, 120) || 'unknown error';

export async function loadUploadedPdfs(files: UploadedPdf[]): Promise<LoadedPdf[]> {
  const L = PDF_IMPORT_LIMITS;
  if (!files.length) throw new PdfImportError('Upload at least one PDF file.');
  if (files.length > L.maxFiles) throw new PdfImportError(`Upload at most ${L.maxFiles} PDF files at once.`);
  if (files.reduce((s, f) => s + f.buffer.length, 0) > L.maxTotalBytes) throw new PdfImportError(`The PDFs together exceed ${L.maxTotalBytes / 1024 / 1024} MB.`);
  const out: LoadedPdf[] = [];
  for (const f of files) {
    const name = safeName(f.name);
    if (f.buffer.length > L.maxFileBytes) throw new PdfImportError(`"${name}" exceeds ${L.maxFileBytes / 1024 / 1024} MB.`);
    // 0 bytes = the browser sent no data (e.g. a cloud-only placeholder file that was never downloaded).
    if (!f.buffer.length) throw new PdfImportError(`"${name}" arrived empty (0 bytes). Pick the file again from a local folder (a cloud-only placeholder sends no data).`);
    // The claimed mimetype is not trusted: a PDF starts with "%PDF-" (some writers put junk bytes before it).
    if (!f.buffer.subarray(0, 1024).includes('%PDF-')) throw new PdfImportError(`"${name}" is not a PDF file (no %PDF- header). Upload the pattern as a .pdf export.`);
    let doc: PDFDocument;
    let pageCount: number;
    try {
      // ignoreEncryption only lets the check below see the flag: pdf-lib's own EncryptedPDFError is compiled to ES5, so
      // `instanceof` never matches it, and encrypted uploads used to be reported as unreadable.
      doc = await PDFDocument.load(f.buffer, { updateMetadata: false, ignoreEncryption: true });
      pageCount = doc.getPageCount(); // throws when the catalog / page tree is missing
    } catch (err) {
      throw new PdfImportError(`"${name}" is damaged or incomplete and could not be read (${reason(err)}). Re-download or re-export it and try again.`);
    }
    // An owner-password PDF (print/edit restrictions) opens in viewers, but pdf-lib cannot decrypt its drawing streams.
    if (doc.isEncrypted) throw new PdfImportError(`"${name}" is encrypted (password or print/edit restrictions), so its lines cannot be copied at 1:1. Upload an unlocked copy: re-export it without protection from the program that made it ("Print to PDF" can change the scale).`);
    if (pageCount === 0) throw new PdfImportError(`"${name}" has no pages.`);
    out.push({ name, buffer: f.buffer, doc });
  }
  return out;
}

interface Geo {
  box: { x: number; y: number; width: number; height: number };
  rot: 0 | 90 | 180 | 270;
  wPt: number;
  hPt: number;
}

function geometry(page: PDFPage): Geo {
  const box = page.getCropBox(); // what viewers show and print (falls back to the MediaBox)
  const rot = ((((Math.round(page.getRotation().angle / 90) * 90) % 360) + 360) % 360) as Geo['rot'];
  const swap = rot === 90 || rot === 270;
  return { box, rot, wPt: swap ? box.height : box.width, hPt: swap ? box.width : box.height };
}

function hasContent(page: PDFPage): boolean {
  const c = page.node.Contents();
  return !!c && !(c instanceof PDFArray && c.size() === 0);
}

/** Which layout a sheet gets and its tiling; always through computeTiling with the whole sheet as the one box. */
function layoutSheet(wMm: number, hMm: number, margin: number, overlap: number): { mode: SheetMode; tiling: Tiling } {
  const whole = (w: number, h: number) => [{ minX: 0, minY: 0, maxX: w, maxY: h }];
  const winW = A4.w - 2 * margin;
  const winH = A4.h - 2 * margin;
  const fits = (w: number, h: number, W: number, H: number, eps: number) => w <= W + eps && h <= H + eps;
  if (fits(wMm, hMm, winW, winH, 0.01)) return { mode: 'single', tiling: computeTiling(wMm, hMm, whole(wMm, hMm), { margin, overlap }) };
  if (fits(wMm, hMm, winH, winW, 0.01)) return { mode: 'single', tiling: computeTiling(wMm, hMm, whole(wMm, hMm), { pageW: A4.h, pageH: A4.w, margin, overlap }) };
  // An A4 page already is a home-print page: one page, no margin. Clamp the sub-millimetre excess so it stays 1 × 1.
  for (const [W, H] of [[A4.w, A4.h], [A4.h, A4.w]]) {
    if (fits(wMm, hMm, W, H, EPS)) {
      const w = Math.min(wMm, W);
      const h = Math.min(hMm, H);
      return { mode: 'passthrough', tiling: computeTiling(w, h, whole(w, h), { pageW: W, pageH: H, margin: 0, overlap: 0 }) };
    }
  }
  // Large sheet: portrait or landscape A4 windows, whichever needs fewer pages (portrait on a tie).
  const portrait = computeTiling(wMm, hMm, whole(wMm, hMm), { margin, overlap });
  const landscape = computeTiling(wMm, hMm, whole(wMm, hMm), { pageW: A4.h, pageH: A4.w, margin, overlap });
  return { mode: 'tiled', tiling: landscape.pages.length < portrait.pages.length ? landscape : portrait };
}

/** Page-by-page plan (sizes, layout, page numbers) — no rendering, so the admin can see it before generating. */
export function planImport(loaded: Array<{ name: string; doc: PDFDocument }>, opts: ImportOptions = {}): ImportPlan {
  const margin = clampNum(opts.margin, 5, 25, 10);
  const overlap = clampNum(opts.overlap, 0, 30, 10);
  const sheets: SourceSheet[] = [];
  let next = 2; // page 1 = print check
  loaded.forEach((f, fi) => {
    f.doc.getPages().forEach((page, pi) => {
      let g: Geo;
      try {
        g = geometry(page);
      } catch (err) {
        throw new PdfImportError(`"${f.name}" page ${pi + 1} has no readable page size (${reason(err)}). Re-export the file and try again.`);
      }
      const wMm = ptToMm(g.wPt);
      const hMm = ptToMm(g.hPt);
      if (!hasContent(page) || wMm < 1 || hMm < 1) {
        sheets.push({ file: fi + 1, fileName: f.name, page: pi + 1, wMm, hMm, rotation: g.rot, mode: 'blank', tiling: null, firstPage: null });
        return;
      }
      const { mode, tiling } = layoutSheet(wMm, hMm, margin, overlap);
      sheets.push({ file: fi + 1, fileName: f.name, page: pi + 1, wMm, hMm, rotation: g.rot, mode, tiling, firstPage: next });
      next += tiling.pages.length;
    });
  });
  const L = PDF_IMPORT_LIMITS;
  if (sheets.length > L.maxSheets) throw new PdfImportError(`The PDFs have ${sheets.length} pages; at most ${L.maxSheets} can be imported at once.`);
  const tilePages = next - 2;
  if (tilePages > L.maxTilePages) throw new PdfImportError(`That would be ${tilePages} A4 pages; at most ${L.maxTilePages}. Upload fewer sheets at once.`);
  if (!sheets.some((s) => s.mode !== 'blank')) throw new PdfImportError('The uploaded PDFs contain only blank pages.');
  const mapPages = sheets.filter((s) => s.mode === 'tiled').length;
  return { margin, overlap, files: loaded.length, sheets, tilePages, mapPages, totalPages: 1 + tilePages + mapPages };
}

/**
 * Embeds one source page (its crop box) into `doc` right away, so a page whose drawing cannot be copied fails here with
 * its file and page number instead of as a bare error when the finished PDF is saved.
 */
async function embedSheet(doc: PDFDocument, page: PDFPage, sheet: Pick<SourceSheet, 'fileName' | 'page'>): Promise<PDFEmbeddedPage> {
  try {
    const { box } = geometry(page);
    const emb = await doc.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
    await emb.embed();
    return emb;
  } catch (err) {
    throw new PdfImportError(`"${sheet.fileName}" page ${sheet.page} cannot be copied at 1:1 (${reason(err)}). Re-export the file and try again.`);
  }
}

/** Test-copies every non-blank page, so "inspect" already rejects what "kit" / "publish" could not build. */
export async function probeSheets(loaded: Array<{ doc: PDFDocument }>, plan: ImportPlan): Promise<void> {
  const scratch = await PDFDocument.create();
  let si = 0;
  for (const f of loaded) {
    for (const page of f.doc.getPages()) {
      const sheet = plan.sheets[si++];
      if (sheet.mode !== 'blank') await embedSheet(scratch, page, sheet);
    }
  }
}

export async function inspectUploadedPdfs(files: UploadedPdf[], opts: ImportOptions = {}): Promise<ImportPlan> {
  const loaded = await loadUploadedPdfs(files);
  const plan = planImport(loaded, opts);
  await probeSheets(loaded, plan);
  return plan;
}

/**
 * Draws the embedded source page so that its DISPLAYED top-left corner sits at (leftMm, topMm) of the target page, at
 * scale 1. A /Rotate'd source page is turned back with the matching rotation (rotating is not rescaling).
 */
function drawSource(page: PDFPage, emb: PDFEmbeddedPage, g: Geo, leftMm: number, topMm: number) {
  const X = leftMm * MM_PT;
  const Y = page.getHeight() - topMm * MM_PT - g.hPt;
  const W0 = g.box.width;
  const H0 = g.box.height;
  const at: Record<Geo['rot'], [number, number]> = { 0: [X, Y], 90: [X, Y + W0], 180: [X + W0, Y + H0], 270: [X + H0, Y] };
  page.drawPage(emb, { x: at[g.rot][0], y: at[g.rot][1], xScale: 1, yScale: 1, rotate: degrees(-g.rot) });
}

function clipWindow(page: PDFPage, t: Tiling) {
  const H = page.getHeight();
  const [l, r, top, bottom] = [t.margin * MM_PT, (t.margin + t.winW) * MM_PT, H - t.margin * MM_PT, H - (t.margin + t.winH) * MM_PT];
  page.pushOperators(pushGraphicsState(), moveTo(l, top), lineTo(r, top), lineTo(r, bottom), lineTo(l, bottom), closePath(), clip(), endPath());
}

async function newDoc(title: string, credit: Attribution, subject: string) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setProducer('CDC Studio sewing pattern studio');
  applyPdfAttribution(doc, credit, subject);
  return { doc, fonts: new PdfFonts(doc) };
}

const addA4 = (doc: PDFDocument, t?: Tiling) => doc.addPage([(t?.pageW ?? A4.w) * MM_PT, (t?.pageH ?? A4.h) * MM_PT]);

/** Builds every output of the import from the uploaded buffers (stateless: nothing is stored). */
export async function tileUploadedPdfs(files: UploadedPdf[], opts: ImportOptions & { title: string; brand: string; attribution?: Partial<Attribution> | null }): Promise<ImportResult> {
  const loaded = await loadUploadedPdfs(files);
  const plan = planImport(loaded, opts);
  if (opts.adhesiveZones && plan.overlap < 5) throw new PdfImportError('Adhesive zones need an overlap of at least 5 mm.');
  const credit = resolveAttribution(opts.attribution);
  const { title, brand } = opts;
  const print = await newDoc(`${title} — A4 home print`, credit, 'A4 home-print sewing pattern, 1:1 scale');
  const guide = opts.adhesiveZones ? await newDoc(`${title} — A4 adhesive guide`, credit, 'Print-shop adhesive (peel-and-stick) zones, page for page with the A4 home print') : null;
  const ow = addA4(print.doc);
  await drawPrims(ow, print.fonts, overviewPrims(plan, title, brand, credit), { ox: 0, oy: 0, pageHpt: ow.getHeight() });
  if (guide) {
    const lg = addA4(guide.doc);
    await drawPrims(lg, guide.fonts, adhesiveLegendPrims(plan, title, brand, credit), { ox: 0, oy: 0, pageHpt: lg.getHeight() });
  }

  let si = 0;
  for (const f of loaded) {
    for (const srcPage of f.doc.getPages()) {
      const sheet = plan.sheets[si++];
      if (sheet.mode === 'blank' || !sheet.tiling) continue;
      const t = sheet.tiling;
      const g = geometry(srcPage);
      // Embed the crop box once per sheet; every tile reuses the same XObject (small file, identical vectors).
      const emb = await embedSheet(print.doc, srcPage, sheet);
      const single = t.cols === 1 && t.rows === 1;
      for (const tile of t.pages) {
        const page = addA4(print.doc, t);
        const ref: TileRef = { sheet, tiling: t, tile };
        if (sheet.mode === 'tiled') {
          // Faint page number behind the pattern helps sorting the printed stack.
          const big = 120;
          const num = String((sheet.firstPage ?? 0) + (tile.number ?? 1) - 1);
          const w = await print.fonts.width(num, big, true);
          await print.fonts.draw(page, num, page.getWidth() / 2 - w / 2, page.getHeight() / 2 - big * 0.35, big, '#f1f1f1', true);
        }
        clipWindow(page, t);
        // Sheet top-left on the page: the window origin minus the tile's offset; a 1 × 1 sheet is centred in its window.
        const cx = single ? (t.winW - sheet.wMm) / 2 : 0;
        const cy = single ? (t.winH - sheet.hMm) / 2 : 0;
        drawSource(page, emb, g, t.margin - tile.x0 + cx, t.margin - tile.y0 + cy);
        page.pushOperators(popGraphicsState());
        await drawPrims(page, print.fonts, tileMarks(ref, plan, brand, credit), { ox: 0, oy: 0, pageHpt: page.getHeight() });
        if (guide) {
          const gp = addA4(guide.doc, t);
          await drawPrims(gp, guide.fonts, adhesivePrims(ref, plan, credit), { ox: 0, oy: 0, pageHpt: gp.getHeight() });
        }
      }
    }
  }

  // Assembly maps: appended to the home-print file (after the tiles) and also saved as their own small PDF.
  const tiled = plan.sheets.filter((s) => s.mode === 'tiled');
  const maps = tiled.length ? await newDoc(`${title} — assembly maps`, credit, 'Assembly maps for the A4 home print') : null;
  for (const sheet of tiled) {
    const prims = assemblyMapPrims(sheet, plan, title, brand, credit);
    for (const target of maps ? [print, maps] : [print]) {
      const page = addA4(target.doc);
      await drawPrims(page, target.fonts, prims, { ox: 0, oy: 0, pageHpt: page.getHeight() });
    }
    if (guide) {
      const gp = addA4(guide.doc);
      await drawPrims(gp, guide.fonts, [{ t: 'text', x: 105, y: 148, size: 3.2, text: 'Assembly map page — no adhesive', anchor: 'middle', color: '#6b7280' }], { ox: 0, oy: 0, pageHpt: gp.getHeight() });
    }
  }

  // Plotter / full-size: credit cover sheet, then every uploaded page copied as it is (1:1, rotation kept). The credit is
  // never stamped onto an uploaded page — its pattern lines may run anywhere; the untouched files ship as `originals`.
  const plotter = await newDoc(`${title} — full-size plotter sheets`, credit, 'Full-size (copyshop / plotter) sewing pattern sheets, 1:1');
  const cover = addA4(plotter.doc);
  await drawPrims(cover, plotter.fonts, plotterCoverPrims(plan, title, brand, credit), { ox: 0, oy: 0, pageHpt: cover.getHeight() });
  for (const f of loaded) for (const p of await plotter.doc.copyPages(f.doc, f.doc.getPageIndices())) plotter.doc.addPage(p);
  const plotterPdf = Buffer.from(await plotter.doc.save());

  return {
    plan,
    a4Pdf: Buffer.from(await print.doc.save()),
    plotterPdf,
    assemblyPdf: maps ? Buffer.from(await maps.doc.save()) : null,
    adhesivePdf: guide ? Buffer.from(await guide.doc.save()) : null,
    originals: loaded.map((f) => ({ name: f.name, buffer: f.buffer })),
  };
}
