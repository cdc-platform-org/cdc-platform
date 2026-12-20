// PDF import mode: uploaded PDF patterns (A0, A4, mixed, rotated, blank pages) become A4 tiles at EXACT 1:1 — page counts,
// page numbering, the scale-1 drawing of every embedded source page, A4 passthrough, the untouched originals, the
// print-shop adhesive guide (only when switched on) and the brand / creator / studio credit in the PDF metadata.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, decodePDFRawStream, degrees } from 'pdf-lib';
import { MM_PT } from '../pdf';
import { PdfImportError, inspectUploadedPdfs, ptToMm, tileUploadedPdfs, type UploadedPdf } from '../tileUploadedPdf';
import { adhesiveZones } from '../uploadedPdfPages';

const mm = (v: number) => (v * 72) / 25.4;
const A0 = { w: mm(841), h: mm(1189) };
const A3 = { w: mm(297), h: mm(420) };
const A4 = { w: mm(210), h: mm(297) };

async function makePdf(name: string, pages: Array<{ w: number; h: number; rotate?: number; blank?: boolean }>): Promise<UploadedPdf> {
  const doc = await PDFDocument.create();
  for (const p of pages) {
    const page = doc.addPage([p.w, p.h]);
    if (!p.blank) {
      page.drawRectangle({ x: 10, y: 10, width: p.w - 20, height: p.h - 20, borderWidth: 1 });
      page.drawLine({ start: { x: 10, y: 10 }, end: { x: p.w - 10, y: p.h - 10 }, thickness: 0.5 });
    }
    if (p.rotate) page.setRotation(degrees(p.rotate));
  }
  return { name, buffer: Buffer.from(await doc.save()) };
}

const base = { title: 'Test Dress Pattern', brand: 'Targo Mania' };

/** Decoded content of one page (all its content streams). */
function pageOps(doc: PDFDocument, index: number): string {
  const c = doc.getPage(index).node.Contents();
  const list = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
  return list.map((s) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString('latin1') : '')).join('\n');
}

/** The transformation matrices of every drawPage block (q … cm … /Name Do) on a page. */
function drawPageBlocks(ops: string): Array<{ name: string; matrices: number[][] }> {
  const out: Array<{ name: string; matrices: number[][] }> = [];
  const re = /q\s+((?:(?:-?[\d.]+\s+){6}cm\s+)+)\/(\S+)\s+Do/g;
  for (let m = re.exec(ops); m; m = re.exec(ops)) {
    const matrices = [...m[1].matchAll(/((?:-?[\d.]+\s+){6})cm/g)].map((x) => x[1].trim().split(/\s+/).map(Number));
    out.push({ name: m[2], matrices });
  }
  return out;
}

describe('ptToMm', () => {
  it('converts PostScript points to millimetres exactly (72 pt = 25.4 mm)', () => {
    expect(ptToMm(72)).toBeCloseTo(25.4, 10);
    expect(ptToMm(A4.w)).toBeCloseTo(210, 6);
    expect(ptToMm(A0.h)).toBeCloseTo(1189, 6);
  });
});

describe('planning (inspect)', () => {
  it('a single A0 sheet becomes 5 × 5 = 25 A4 pages (+ print check + assembly map = 27)', async () => {
    const plan = await inspectUploadedPdfs([await makePdf('a0.pdf', [A0])]);
    expect(plan.sheets).toHaveLength(1);
    const [s] = plan.sheets;
    expect(s.mode).toBe('tiled');
    expect(s.wMm).toBeCloseTo(841, 3);
    expect(s.hMm).toBeCloseTo(1189, 3);
    expect([s.tiling!.cols, s.tiling!.rows]).toEqual([5, 5]);
    expect(plan.tilePages).toBe(25);
    expect(plan.mapPages).toBe(1);
    expect(plan.totalPages).toBe(27);
    expect(s.firstPage).toBe(2);
  });

  it('Single A4 source page stays 1 tile (passthrough, portrait or landscape) and gets no assembly map', async () => {
    for (const page of [A4, { w: A4.h, h: A4.w }]) {
      const plan = await inspectUploadedPdfs([await makePdf('a4.pdf', [page])]);
      expect(plan.sheets[0].mode).toBe('passthrough');
      expect(plan.sheets[0].tiling!.pages).toHaveLength(1);
      expect(plan.tilePages).toBe(1);
      expect(plan.mapPages).toBe(0);
      expect(plan.totalPages).toBe(2);
    }
  });

  it('a small page that fits inside the A4 print window is one page', async () => {
    const plan = await inspectUploadedPdfs([await makePdf('small.pdf', [{ w: mm(100), h: mm(150) }])]);
    expect(plan.sheets[0].mode).toBe('single');
    expect(plan.tilePages).toBe(1);
  });

  it('mixed multi-page PDFs: sizes per page, blank pages skipped, page numbers run across files', async () => {
    const plan = await inspectUploadedPdfs([await makePdf('mixed.pdf', [A4, A0, { ...A4, blank: true }]), await makePdf('a3.pdf', [A3])]);
    expect(plan.sheets.map((s) => s.mode)).toEqual(['passthrough', 'tiled', 'blank', 'tiled']);
    expect(plan.sheets.map((s) => s.firstPage)).toEqual([2, 3, null, 28]);
    expect(plan.sheets[3].tiling!.pages).toHaveLength(4); // A3 = 2 × 2 portrait windows
    expect(plan.tilePages).toBe(1 + 25 + 4);
    expect(plan.mapPages).toBe(2);
    expect(plan.totalPages).toBe(1 + 30 + 2);
  });

  it('a /Rotate 90 page is measured as displayed (landscape A3)', async () => {
    const plan = await inspectUploadedPdfs([await makePdf('rot.pdf', [{ ...A3, rotate: 90 }])]);
    expect(plan.sheets[0].rotation).toBe(90);
    expect(plan.sheets[0].wMm).toBeCloseTo(420, 3);
    expect(plan.sheets[0].hMm).toBeCloseTo(297, 3);
  });

  it('rejects files that are not PDFs and PDFs with only blank pages', async () => {
    await expect(inspectUploadedPdfs([{ name: 'x.pdf', buffer: Buffer.from('hello world') }])).rejects.toBeInstanceOf(PdfImportError);
    await expect(inspectUploadedPdfs([await makePdf('blank.pdf', [{ ...A4, blank: true }])])).rejects.toThrow(/blank/);
  });
});

// Every unusable upload must end as a PdfImportError (→ HTTP 400 with this text) naming the file, never a bare 500.
describe('unreadable uploads get a clear, file-specific reason', () => {
  const inspectOne = (name: string, buffer: Buffer) => inspectUploadedPdfs([{ name, buffer }]);
  const expectImportError = async (p: Promise<unknown>, re: RegExp) => {
    const err = await p.then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(PdfImportError);
    expect((err as Error).message).toMatch(re);
  };
  const withDoc = async (edit: (doc: PDFDocument) => void) => {
    const { buffer } = await makePdf('x.pdf', [A4]);
    const doc = await PDFDocument.load(buffer);
    edit(doc);
    return Buffer.from(await doc.save({ useObjectStreams: false }));
  };

  it('an empty (0-byte) file says it arrived empty', async () => {
    await expectImportError(inspectOne('4. koka kola wina.PDF', Buffer.alloc(0)), /"4\. koka kola wina\.PDF" arrived empty \(0 bytes\)/);
  });

  it('an encrypted PDF says encrypted, not "could not be read" (pdf-lib errors fail instanceof)', async () => {
    const enc = await withDoc((doc) => {
      doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard', V: 2, R: 3 });
    });
    await expectImportError(inspectOne('ქართული თარგი.pdf', enc), /"ქართული თარგი\.pdf" is encrypted .*unlocked copy/);
  });

  it('truncated and catalog-less files say damaged, with the parser reason', async () => {
    const { buffer } = await makePdf('x.pdf', [A4]);
    await expectImportError(inspectOne('cut.pdf', buffer.subarray(0, 60)), /"cut\.pdf" is damaged or incomplete .*\(.+\)\. Re-download/);
    await expectImportError(inspectOne('nocat.pdf', Buffer.from(`%PDF-1.7\n${'x'.repeat(400)}`)), /"nocat\.pdf" is damaged or incomplete/);
  });

  it('a page without a readable size names the file and page', async () => {
    const bad = await withDoc((doc) => doc.getPage(0).node.set(PDFName.of('MediaBox'), PDFNumber.of(3)));
    await expectImportError(inspectOne('box.pdf', bad), /"box\.pdf" page 1 has no readable page size/);
  });

  it('inspect already fails on a page whose drawing cannot be copied (what kit / publish would hit later)', async () => {
    const bad = await withDoc((doc) => doc.getPage(0).node.set(PDFName.of('Contents'), PDFNumber.of(5)));
    await expectImportError(inspectOne('lines.pdf', bad), /"lines\.pdf" page 1 cannot be copied at 1:1/);
  });

  it('a file of the batch that fails is named, after the good ones', async () => {
    const good = await makePdf('1. koka kola hudi.PDF', [A3]);
    await expectImportError(inspectUploadedPdfs([good, { name: '2. koka kola jibe.PDF', buffer: Buffer.alloc(0) }]), /^"2\. koka kola jibe\.PDF"/);
  });
});

describe('tileUploadedPdfs (rendering)', () => {
  it('draws every A0 tile at scale 1 at the exact window offset, with print check and assembly map', async () => {
    const file = await makePdf('a0.pdf', [A0]);
    const res = await tileUploadedPdfs([file], base);
    const out = await PDFDocument.load(res.a4Pdf);
    expect(out.getPageCount()).toBe(27);
    for (const p of out.getPages()) {
      expect(p.getWidth()).toBeCloseTo(A4.w, 2);
      expect(p.getHeight()).toBeCloseTo(A4.h, 2);
    }
    const t = res.plan.sheets[0].tiling!;
    for (const [i, tile] of t.pages.slice(0, 3).entries()) {
      const blocks = drawPageBlocks(pageOps(out, 1 + i));
      expect(blocks).toHaveLength(1);
      const [translate, ...rest] = blocks[0].matrices;
      // translate = the window origin minus the tile offset, in points (top-left → PDF bottom-left)
      expect(translate[4]).toBeCloseTo((t.margin - tile.x0) * MM_PT, 2);
      expect(translate[5]).toBeCloseTo(A4.h - (t.margin - tile.y0) * MM_PT - A0.h, 2);
      // every other matrix is identity / rotation only: no scaling anywhere
      for (const m of [translate, ...rest]) for (const v of m.slice(0, 4)) expect([0, 1, -1].some((x) => Math.abs(Math.abs(v) - Math.abs(x)) < 1e-6)).toBe(true);
      for (const m of rest) expect(Math.abs(m[0] * m[3] - m[1] * m[2])).toBeCloseTo(1, 6);
      // the embedded form XObject is the whole source page in its own points (embedded, not resized)
      const xobjects = out.getPage(1 + i).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
      const form = xobjects.lookup(PDFName.of(blocks[0].name)) as PDFRawStream;
      const bbox = form.dict.lookup(PDFName.of('BBox'), PDFArray).asArray().map((n) => (n as PDFNumber).asNumber());
      expect(bbox[2] - bbox[0]).toBeCloseTo(A0.w, 2);
      expect(bbox[3] - bbox[1]).toBeCloseTo(A0.h, 2);
    }
    expect(res.assemblyPdf).not.toBeNull();
    expect((await PDFDocument.load(res.assemblyPdf!)).getPageCount()).toBe(1);
  }, 120_000);

  it('Single A4 source page stays 1 tile: placed at (0, 0), unscaled, no assembly map', async () => {
    const res = await tileUploadedPdfs([await makePdf('a4.pdf', [A4])], base);
    const out = await PDFDocument.load(res.a4Pdf);
    expect(out.getPageCount()).toBe(2);
    const [block] = drawPageBlocks(pageOps(out, 1));
    expect(block.matrices[0][4]).toBeCloseTo(0, 2);
    expect(block.matrices[0][5]).toBeCloseTo(0, 2);
    expect(res.assemblyPdf).toBeNull();
    expect(res.a4Pdf.length).toBeGreaterThan(1000);
  }, 60_000);

  it('keeps the uploads byte for byte and copies every page 1:1 into the plotter file behind a cover sheet', async () => {
    const one = await makePdf('mixed.pdf', [A4, A0, { ...A3, rotate: 90 }]);
    const two = await makePdf('a3.pdf', [A3]);
    const res = await tileUploadedPdfs([one, two], base);
    expect(res.originals.map((f) => f.buffer)).toEqual([one.buffer, two.buffer]);
    const plotter = await PDFDocument.load(res.plotterPdf);
    expect(plotter.getPageCount()).toBe(1 + 4);
    expect(plotter.getPage(0).getWidth()).toBeCloseTo(A4.w, 2); // cover sheet
    const src = [A4, A0, A3, A3];
    src.forEach((s, i) => {
      const p = plotter.getPage(i + 1);
      expect(p.getWidth()).toBeCloseTo(s.w, 2);
      expect(p.getHeight()).toBeCloseTo(s.h, 2);
    });
    expect(plotter.getPage(3).getRotation().angle).toBe(90);
    // 1 print check + (1 + 25 + 4 + 4) tiles + 3 maps (A0, rotated A3, A3)
    expect((await PDFDocument.load(res.a4Pdf)).getPageCount()).toBe(res.plan.totalPages);
  }, 120_000);

  it('the adhesive guide PDF is generated only when adhesiveZones is true, page for page with the home print', async () => {
    const file = await makePdf('a3.pdf', [A3]);
    const off = await tileUploadedPdfs([file], base);
    expect(off.adhesivePdf).toBeNull();
    const on = await tileUploadedPdfs([file], { ...base, adhesiveZones: true });
    expect(on.adhesivePdf).not.toBeNull();
    expect((await PDFDocument.load(on.adhesivePdf!)).getPageCount()).toBe((await PDFDocument.load(on.a4Pdf)).getPageCount());
    // The home print is the same with or without the guide (the zones never clutter it).
    expect((await PDFDocument.load(on.a4Pdf)).getPageCount()).toBe((await PDFDocument.load(off.a4Pdf)).getPageCount());
    await expect(tileUploadedPdfs([file], { ...base, adhesiveZones: true, overlap: 3 })).rejects.toThrow(/at least 5 mm/);
  }, 120_000);

  it('adhesive boxes on one page cover exactly the target boxes of its neighbour (same sheet area, same id)', async () => {
    const plan = await inspectUploadedPdfs([await makePdf('a3.pdf', [A3])]);
    const sheet = plan.sheets[0];
    const t = sheet.tiling!;
    const left = t.pages.find((p) => p.col === 0 && p.row === 0)!;
    const right = t.pages.find((p) => p.col === 1 && p.row === 0)!;
    const a = adhesiveZones({ sheet, tiling: t, tile: left }).adhesive.find((z) => z.id.endsWith('R'))!;
    const b = adhesiveZones({ sheet, tiling: t, tile: right }).target.find((z) => z.id === a.id)!;
    expect(b).toBeDefined();
    // page mm → sheet mm: x - margin + tile.x0
    expect(a.box.minX - t.margin + left.x0).toBeCloseTo(b.box.minX - t.margin + right.x0, 6);
    expect(a.box.maxX - t.margin + left.x0).toBeCloseTo(b.box.maxX - t.margin + right.x0, 6);
    expect(a.box.minY).toBeCloseTo(b.box.minY, 6);
    expect(a.box.maxY).toBeCloseTo(b.box.maxY, 6);
    // inside the overlap strip of the right edge
    expect(a.box.minX).toBeGreaterThanOrEqual(t.margin + t.winW - t.overlap);
    expect(a.box.maxX).toBeLessThanOrEqual(t.margin + t.winW);
  });

  it('writes the default credit into every PDF and honours an override', async () => {
    const file = await makePdf('a3.pdf', [A3]);
    const res = await tileUploadedPdfs([file], { ...base, adhesiveZones: true });
    for (const pdf of [res.a4Pdf, res.plotterPdf, res.assemblyPdf!, res.adhesivePdf!]) {
      const doc = await PDFDocument.load(pdf, { updateMetadata: false });
      expect(doc.getAuthor()).toBe('Mania Vashakidze');
      expect(doc.getCreator()).toBe('cdc.org.ge Studio');
      expect(doc.getKeywords()).toContain('Targo Mania');
    }
    const custom = await tileUploadedPdfs([file], { ...base, attribution: { creator: 'Ana Designer', studio: '', organization: 'Atelier A' } });
    const doc = await PDFDocument.load(custom.a4Pdf, { updateMetadata: false });
    expect(doc.getAuthor()).toBe('Ana Designer');
    expect(doc.getCreator()).toBe('cdc.org.ge Studio'); // blank field → default
    expect(doc.getKeywords()).toContain('Atelier A');
  }, 120_000);
});
