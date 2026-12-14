/**
 * Book Studio — PDF inspection for the KDP preflight (reads the produced PDF, never our intent).
 * Exports: PageInfo, FontInfo, ImageInfo, PdfReport, inspectPdf.
 *
 * Uses pdf-lib (already a dependency) only: page boxes, whether each font program is embedded, and the effective
 * resolution of every placed image (pixels ÷ the size it is drawn at, from the content stream's q/Q/cm/Do
 * operators). Text-level checks (Unicode round-trip) live in the spike script, which can use pdf-parse.
 */
import { PDFArray, PDFContentStream, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from 'pdf-lib';
import { INCH_TO_PT } from '../kdp/kdpSpecs';

export interface PageInfo {
  widthIn: number;
  heightIn: number;
  hasTrimBox: boolean;
  hasBleedBox: boolean;
}
export interface FontInfo {
  name: string;
  embedded: boolean;
  /** Pages (1-based) that reference the font. */
  pages: number[];
}
export interface ImageInfo {
  page: number;
  pxWidth: number;
  pxHeight: number;
  placedWidthIn: number;
  placedHeightIn: number;
  /** min(horizontal, vertical) effective ppi. */
  ppi: number;
}
export interface PdfReport {
  pageCount: number;
  pages: PageInfo[];
  fonts: FontInfo[];
  images: ImageInfo[];
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

function dictOf(doc: PDFDocument, obj: unknown): PDFDict | undefined {
  const resolved = obj instanceof PDFRef ? doc.context.lookup(obj) : obj;
  return resolved instanceof PDFDict ? resolved : undefined;
}

function fontIsEmbedded(doc: PDFDocument, font: PDFDict): boolean {
  const subtype = font.get(PDFName.of('Subtype'));
  let descriptor: PDFDict | undefined;
  if (subtype === PDFName.of('Type0')) {
    const descendants = doc.context.lookup(font.get(PDFName.of('DescendantFonts')));
    const first = descendants instanceof PDFArray ? descendants.lookup(0) : undefined;
    const cid = first instanceof PDFDict ? first : undefined;
    descriptor = cid && dictOf(doc, cid.get(PDFName.of('FontDescriptor')));
  } else {
    descriptor = dictOf(doc, font.get(PDFName.of('FontDescriptor')));
  }
  if (!descriptor) return false; // the 14 standard fonts have no descriptor and are never embedded
  return ['FontFile', 'FontFile2', 'FontFile3'].some((k) => descriptor!.has(PDFName.of(k)));
}

function contentBytes(doc: PDFDocument, contents: unknown): Uint8Array {
  const parts: Uint8Array[] = [];
  const push = (stream: unknown) => {
    if (stream instanceof PDFRawStream) parts.push(decodePDFRawStream(stream).decode());
    else if (stream instanceof PDFContentStream || stream instanceof PDFStream) parts.push((stream as PDFContentStream).getUnencodedContents());
  };
  const resolved = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
  if (resolved instanceof PDFArray) for (let i = 0; i < resolved.size(); i += 1) push(resolved.lookup(i));
  else push(resolved);
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; out[at] = 0x0a; at += 1; }
  return out;
}

type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: Matrix): Matrix => [
  n[0] * m[0] + n[1] * m[2], n[0] * m[1] + n[1] * m[3],
  n[2] * m[0] + n[3] * m[2], n[2] * m[1] + n[3] * m[3],
  n[4] * m[0] + n[5] * m[2] + m[4], n[4] * m[1] + n[5] * m[3] + m[5],
];

/** Walks q / Q / cm / Do tokens and returns the matrix in force at each `Do` of a named XObject. */
function placements(content: string): Array<{ name: string; m: Matrix }> {
  const tokens = content.match(/\/[^\s/\[\]<>()]+|[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?|[A-Za-z*'"]+/g) ?? [];
  const out: Array<{ name: string; m: Matrix }> = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const operands: string[] = [];
  for (const t of tokens) {
    if (t === 'q') { stack.push(ctm); operands.length = 0; }
    else if (t === 'Q') { ctm = stack.pop() ?? ctm; operands.length = 0; }
    else if (t === 'cm') {
      const n = operands.slice(-6).map(Number);
      if (n.length === 6 && n.every(Number.isFinite)) ctm = mul(n as Matrix, ctm);
      operands.length = 0;
    } else if (t === 'Do') {
      const name = operands[operands.length - 1];
      if (name?.startsWith('/')) out.push({ name: name.slice(1), m: ctm });
      operands.length = 0;
    } else operands.push(t);
  }
  return out;
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfReport> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
  const pages: PageInfo[] = [];
  const fonts = new Map<string, FontInfo>();
  const images: ImageInfo[] = [];

  doc.getPages().forEach((page, index) => {
    const { width, height } = page.getMediaBox();
    pages.push({
      widthIn: round(width / INCH_TO_PT, 4),
      heightIn: round(height / INCH_TO_PT, 4),
      hasTrimBox: page.node.has(PDFName.of('TrimBox')),
      hasBleedBox: page.node.has(PDFName.of('BleedBox')),
    });
    const pageNo = index + 1;
    const resources = page.node.Resources();
    const fontDict = resources && dictOf(doc, resources.get(PDFName.of('Font')));
    for (const [key, ref] of fontDict?.entries() ?? []) {
      const font = dictOf(doc, ref);
      if (!font) continue;
      const baseFont = font.get(PDFName.of('BaseFont'));
      const name = baseFont instanceof PDFName ? baseFont.decodeText() : key.decodeText();
      const entry = fonts.get(name) ?? { name, embedded: fontIsEmbedded(doc, font), pages: [] };
      if (!entry.pages.includes(pageNo)) entry.pages.push(pageNo);
      fonts.set(name, entry);
    }
    const xobjects = resources && dictOf(doc, resources.get(PDFName.of('XObject')));
    if (!xobjects) return;
    const contents = page.node.get(PDFName.of('Contents'));
    const text = Buffer.from(contentBytes(doc, contents)).toString('latin1');
    for (const { name, m } of placements(text)) {
      const stream = doc.context.lookup(xobjects.get(PDFName.of(name)));
      const dict = stream instanceof PDFStream ? stream.dict : undefined;
      if (!dict || dict.get(PDFName.of('Subtype')) !== PDFName.of('Image')) continue;
      const px = dict.get(PDFName.of('Width'));
      const py = dict.get(PDFName.of('Height'));
      if (!(px instanceof PDFNumber) || !(py instanceof PDFNumber)) continue;
      const placedW = Math.hypot(m[0], m[1]) / INCH_TO_PT;
      const placedH = Math.hypot(m[2], m[3]) / INCH_TO_PT;
      if (placedW <= 0 || placedH <= 0) continue;
      images.push({
        page: pageNo,
        pxWidth: px.asNumber(),
        pxHeight: py.asNumber(),
        placedWidthIn: round(placedW, 4),
        placedHeightIn: round(placedH, 4),
        ppi: round(Math.min(px.asNumber() / placedW, py.asNumber() / placedH), 1),
      });
    }
  });
  return { pageCount: pages.length, pages, fonts: [...fonts.values()], images };
}
