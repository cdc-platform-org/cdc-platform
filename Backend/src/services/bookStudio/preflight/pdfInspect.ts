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
  const push = (node: unknown, depth: number) => {
    const resolved = node instanceof PDFRef ? doc.context.lookup(node) : node;
    if (resolved instanceof PDFArray) {
      if (depth < 4) for (let i = 0; i < resolved.size(); i += 1) push(resolved.get(i), depth + 1); // Contents arrays may nest
    } else if (resolved instanceof PDFRawStream) parts.push(decodePDFRawStream(resolved).decode());
    else if (resolved instanceof PDFContentStream || resolved instanceof PDFStream) parts.push((resolved as PDFContentStream).getUnencodedContents());
  };
  push(contents, 0);
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; out[at] = 0x0a; at += 1; }
  return out;
}

type Matrix = [number, number, number, number, number, number];
// PDF uses row vectors: a point is transformed by M and then by the CTM, so `cm` makes CTM' = M x CTM.
// mulM(a, b) = a x b (apply a first, then b).
const mulM = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/**
 * Removes literal strings `( ... )` (nesting + backslash escapes), hex strings `< ... >` and inline images `BI ... EI`,
 * so their bytes can never be mistaken for the q / Q / cm / Do operators (a glyph string like `(\000q)` contains a `q`).
 */
function scrub(content: string): string {
  let out = '';
  let i = 0;
  while (i < content.length) {
    const ch = content[i];
    if (ch === '(') {
      let depth = 1;
      i += 1;
      while (i < content.length && depth > 0) {
        if (content[i] === '\\') i += 2;
        else { if (content[i] === '(') depth += 1; else if (content[i] === ')') depth -= 1; i += 1; }
      }
      out += ' ';
    } else if (ch === '<' && content[i + 1] !== '<') {
      const end = content.indexOf('>', i);
      i = end === -1 ? content.length : end + 1;
      out += ' ';
    } else if (ch === 'B' && content.startsWith('BI', i) && /\s/.test(content[i + 2] ?? '') && /[\s>\]]|^$/.test(content[i - 1] ?? ' ')) {
      const from = content.indexOf('EI', i + 2);
      i = from === -1 ? content.length : from + 2;
      out += ' ';
    } else { out += ch; i += 1; }
  }
  return out;
}

/** Walks q / Q / cm / Do tokens from `start` and returns the matrix in force at each `Do` of a named XObject. */
function placements(rawContent: string, start: Matrix): Array<{ name: string; m: Matrix }> {
  const tokens = scrub(rawContent).match(/\/[^\s/\[\]<>()]+|[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?|[A-Za-z*'"]+/g) ?? [];
  const out: Array<{ name: string; m: Matrix }> = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = start;
  const operands: string[] = [];
  for (const t of tokens) {
    if (t === 'q') { stack.push(ctm); operands.length = 0; }
    else if (t === 'Q') { ctm = stack.pop() ?? ctm; operands.length = 0; }
    else if (t === 'cm') {
      const n = operands.slice(-6).map(Number);
      if (n.length === 6 && n.every(Number.isFinite)) ctm = mulM(n as Matrix, ctm);
      operands.length = 0;
    } else if (t === 'Do') {
      const name = operands[operands.length - 1];
      if (name?.startsWith('/')) out.push({ name: name.slice(1), m: ctm });
      operands.length = 0;
    } else operands.push(t);
  }
  return out;
}

const MAX_FORM_DEPTH = 6;

export async function inspectPdf(bytes: Uint8Array): Promise<PdfReport> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
  const pages: PageInfo[] = [];
  const fonts = new Map<string, FontInfo>();
  const images: ImageInfo[] = [];

  function collectFonts(resources: PDFDict | undefined, pageNo: number) {
    const fontDict = resources && dictOf(doc, resources.get(PDFName.of('Font')));
    for (const [key, ref] of fontDict?.entries() ?? []) {
      const font = dictOf(doc, ref);
      if (!font) continue;
      const baseFont = font.get(PDFName.of('BaseFont'));
      const name = baseFont instanceof PDFName ? baseFont.decodeText() : key.decodeText();
      const embedded = fontIsEmbedded(doc, font);
      const entry = fonts.get(name) ?? { name, embedded, pages: [] };
      // Two different font dicts can share a BaseFont: ONE unembedded copy makes the whole name unembedded.
      entry.embedded = entry.embedded && embedded;
      if (!entry.pages.includes(pageNo)) entry.pages.push(pageNo);
      fonts.set(name, entry);
    }
  }

  // Images and fonts inside Form XObjects count too (a page can be one big `/Fm1 Do`).
  function walk(resources: PDFDict | undefined, content: string, start: Matrix, pageNo: number, depth: number, seen: Set<PDFRef>) {
    collectFonts(resources, pageNo);
    const xobjects = resources && dictOf(doc, resources.get(PDFName.of('XObject')));
    if (!xobjects) return;
    for (const { name, m } of placements(content, start)) {
      const ref = xobjects.get(PDFName.of(name));
      const stream = doc.context.lookup(ref);
      const dict = stream instanceof PDFStream ? stream.dict : undefined;
      if (!dict) continue;
      const subtype = dict.get(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Image')) {
        const px = dict.get(PDFName.of('Width'));
        const py = dict.get(PDFName.of('Height'));
        if (!(px instanceof PDFNumber) || !(py instanceof PDFNumber)) continue;
        // The unit square is mapped through m: its two edge vectors are (a, b) and (c, d).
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
      } else if (subtype === PDFName.of('Form') && depth < MAX_FORM_DEPTH && !(ref instanceof PDFRef && seen.has(ref))) {
        const matrixObj = dict.get(PDFName.of('Matrix'));
        let formMatrix = IDENTITY;
        if (matrixObj instanceof PDFArray && matrixObj.size() === 6) {
          const nums = Array.from({ length: 6 }, (_, i) => (matrixObj.lookup(i) as PDFNumber).asNumber());
          if (nums.every(Number.isFinite)) formMatrix = nums as Matrix;
        }
        const formResources = dictOf(doc, dict.get(PDFName.of('Resources'))) ?? resources;
        const nextSeen = new Set(seen);
        if (ref instanceof PDFRef) nextSeen.add(ref);
        const formContent = stream instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1') : '';
        walk(formResources, formContent, mulM(formMatrix, m), pageNo, depth + 1, nextSeen);
      }
    }
  }

  doc.getPages().forEach((page, index) => {
    const { width, height } = page.getMediaBox();
    pages.push({
      widthIn: round(width / INCH_TO_PT, 4),
      heightIn: round(height / INCH_TO_PT, 4),
      hasTrimBox: page.node.has(PDFName.of('TrimBox')),
      hasBleedBox: page.node.has(PDFName.of('BleedBox')),
    });
    const text = Buffer.from(contentBytes(doc, page.node.get(PDFName.of('Contents')))).toString('latin1');
    walk(page.node.Resources(), text, IDENTITY, index + 1, 0, new Set());
  });
  return { pageCount: pages.length, pages, fonts: [...fonts.values()], images };
}
