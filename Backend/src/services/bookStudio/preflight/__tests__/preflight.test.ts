import { PDFDocument, StandardFonts, degrees, PDFName, PDFString } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import { woffToSfnt } from '../../../childrensBook/woffToSfnt';
import sharp from 'sharp';
import { checkCover, checkInterior, hasErrors } from '../rules';
import { inspectPdf } from '../pdfInspect';
import { coverDimensions, interiorPageSize } from '../../kdp/kdpSpecs';

const PT = 72;

async function makePdf(opts: { pages: number; widthIn: number; heightIn: number; font?: boolean; imagePx?: number; imageIn?: number }) {
  const doc = await PDFDocument.create();
  const font = opts.font === false ? null : await doc.embedFont(StandardFonts.Helvetica); // standard font: NOT embedded
  const jpeg = opts.imagePx
    ? await doc.embedJpg(await sharp({ create: { width: opts.imagePx, height: opts.imagePx, channels: 3, background: '#88aa44' } }).jpeg().toBuffer())
    : null;
  for (let i = 0; i < opts.pages; i += 1) {
    const page = doc.addPage([opts.widthIn * PT, opts.heightIn * PT]);
    if (font) page.drawText('Hello', { x: 40, y: 40, size: 12, font });
    if (jpeg && i === 0) page.drawImage(jpeg, { x: 10, y: 10, width: (opts.imageIn ?? 1) * PT, height: (opts.imageIn ?? 1) * PT });
  }
  return doc.save();
}

describe('pdfInspect', () => {
  test('reads page size, non-embedded fonts and the effective ppi of a placed image', async () => {
    const report = await inspectPdf(await makePdf({ pages: 2, widthIn: 6, heightIn: 9, imagePx: 600, imageIn: 2 }));
    expect(report.pageCount).toBe(2);
    expect(report.pages[0]).toMatchObject({ widthIn: 6, heightIn: 9 });
    expect(report.fonts).toEqual([expect.objectContaining({ name: 'Helvetica', embedded: false })]);
    expect(report.images).toHaveLength(1);
    expect(report.images[0].ppi).toBeCloseTo(300, 0); // 600 px over 2 in
    expect(report.images[0].placedWidthIn).toBeCloseTo(2, 3);
  });
});

describe('pdfInspect correctness cases', () => {
  const jpeg = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#335577' } }).jpeg().toBuffer();

  test('rotated non-square image keeps its axes (CTM order)', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedJpg(await jpeg(1500, 3000));
    // drawn 10 x 5 in but rotated 90deg: 1500 px over 5 in = 300 ppi, 3000 px over 10 in = 300 ppi
    doc.addPage([12 * PT, 12 * PT]).drawImage(img, { x: 6 * PT, y: PT, width: 5 * PT, height: 10 * PT, rotate: degrees(90) });
    const report = await inspectPdf(await doc.save());
    expect(report.images[0].ppi).toBeCloseTo(300, 0);
    // same pixels squeezed to a 10 x 5 box on the other axis pair would be 150 ppi: prove the axes are not swapped
    const doc2 = await PDFDocument.create();
    const img2 = await doc2.embedJpg(await jpeg(1500, 3000));
    doc2.addPage([12 * PT, 12 * PT]).drawImage(img2, { x: 6 * PT, y: PT, width: 10 * PT, height: 5 * PT, rotate: degrees(90) });
    expect((await inspectPdf(await doc2.save())).images[0].ppi).toBeCloseTo(150, 0);
  });

  test('a glyph string containing the letter q does not corrupt the graphics state', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedJpg(await jpeg(1500, 1500));
    const page = doc.addPage([12 * PT, 12 * PT]);
    page.drawImage(img, { x: 0, y: 0, width: 5 * PT, height: 5 * PT }); // 300 ppi
    // splice a hostile text string in front of the draw: "(\\000q)" holds a q byte
    const contents = page.node.Contents();
    expect(contents).toBeDefined();
    const text = 'q 0.5 0 0 0.5 0 0 cm BT /F1 1 Tf (\\000q) Tj ET Q\n';
    const stream = doc.context.stream(text);
    const ref = doc.context.register(stream);
    page.node.set(PDFName.of('Contents'), doc.context.obj([ref, page.node.get(PDFName.of('Contents'))]));
    const report = await inspectPdf(await doc.save());
    expect(report.images[0].ppi).toBeCloseTo(300, 0);
    void PDFString;
  });

  test('an image drawn inside a Form XObject is found', async () => {
    const doc = await PDFDocument.create();
    const img = await doc.embedJpg(await jpeg(100, 100));
    const page = doc.addPage([12 * PT, 12 * PT]);
    const imageRef = (img as unknown as { ref: import('pdf-lib').PDFRef }).ref;
    const form = doc.context.stream('q 360 0 0 360 0 0 cm /Im0 Do Q', {
      Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 720, 720],
      Resources: doc.context.obj({ XObject: { Im0: imageRef } }),
    });
    const formRef = doc.context.register(form);
    page.node.setXObject(PDFName.of('Fm1'), formRef);
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream('q 1 0 0 1 0 0 cm /Fm1 Do Q')));
    const report = await inspectPdf(await doc.save());
    expect(report.images).toHaveLength(1);
    expect(report.images[0].ppi).toBeCloseTo(20, 0); // 100 px over 5 in
  });

  test('an embedded font is reported embedded, and one unembedded copy taints the shared name', async () => {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const woff = require.resolve('@fontsource/literata/files/literata-latin-400-normal.woff');
    const embedded = await doc.embedFont(woffToSfnt(fs.readFileSync(woff)), { subset: true });
    doc.addPage([PT * 6, PT * 9]).drawText('Hello', { x: 20, y: 20, size: 12, font: embedded });
    const ok = await inspectPdf(await doc.save());
    expect(ok.fonts.length).toBeGreaterThan(0);
    expect(ok.fonts.every((f) => f.embedded)).toBe(true);

    const doc2 = await PDFDocument.create();
    const helv = await doc2.embedFont(StandardFonts.Helvetica);
    const helv2 = await doc2.embedFont(StandardFonts.Helvetica);
    doc2.addPage([PT * 6, PT * 9]).drawText('a', { font: helv, size: 10 });
    doc2.addPage([PT * 6, PT * 9]).drawText('b', { font: helv2, size: 10 });
    const report = await inspectPdf(await doc2.save());
    expect(report.fonts).toHaveLength(1);
    expect(report.fonts[0].embedded).toBe(false);
  });
});

describe('KDP preflight rules', () => {
  test('cream paper has a lower page limit', async () => {
    const size6x9 = interiorPageSize('6x9', false);
    const report = await inspectPdf(await makePdf({ pages: 800, widthIn: size6x9.widthIn, heightIn: size6x9.heightIn, font: false }));
    expect(checkInterior(report, { trim: '6x9', bleed: false, paper: 'white' }).map((i) => i.code)).not.toContain('PAGE_COUNT_RANGE');
    expect(checkInterior(report, { trim: '6x9', bleed: false, paper: 'cream' }).map((i) => i.code)).toContain('PAGE_COUNT_RANGE');
  });

  const size = interiorPageSize('6x9', false);

  test('blocks an interior with odd pages, wrong size, unembedded font and a soft image', async () => {
    const report = await inspectPdf(await makePdf({ pages: 25, widthIn: 5, heightIn: 8, imagePx: 300, imageIn: 2 }));
    const codes = checkInterior(report, { trim: '6x9', bleed: false }).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['PAGE_COUNT_ODD', 'PAGE_SIZE', 'FONT_NOT_EMBEDDED', 'IMAGE_PPI_LOW']));
    expect(hasErrors(checkInterior(report, { trim: '6x9', bleed: false }))).toBe(true);
  });

  test('flags the page-count range and a declared/actual mismatch', async () => {
    const report = await inspectPdf(await makePdf({ pages: 10, widthIn: size.widthIn, heightIn: size.heightIn, font: false }));
    const codes = checkInterior(report, { trim: '6x9', bleed: false, declaredPages: 12 }).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['PAGE_COUNT_RANGE', 'PAGE_COUNT_MISMATCH']));
    expect(codes).not.toContain('PAGE_SIZE');
  });

  test('150-299 ppi is a warning, not an error', async () => {
    const report = await inspectPdf(await makePdf({ pages: 24, widthIn: size.widthIn, heightIn: size.heightIn, font: false, imagePx: 500, imageIn: 2 })); // 250 ppi
    const issues = checkInterior(report, { trim: '6x9', bleed: false });
    expect(issues).toEqual([expect.objectContaining({ severity: 'WARN', code: 'IMAGE_PPI_BELOW_300' })]);
    expect(hasErrors(issues)).toBe(false);
  });

  test('cover size must match the calculated wrap for the final page count', async () => {
    const c = coverDimensions('6x9', 200, 'white');
    const ok = await inspectPdf(await makePdf({ pages: 1, widthIn: c.widthIn, heightIn: c.heightIn, font: false }));
    expect(checkCover(ok, { trim: '6x9', paper: 'white', interiorPages: 200 })).toEqual([]);
    // the same file is wrong for a 300-page book (thicker spine)
    expect(checkCover(ok, { trim: '6x9', paper: 'white', interiorPages: 300 }).map((i) => i.code)).toEqual(['COVER_SIZE']);
    const multi = await inspectPdf(await makePdf({ pages: 2, widthIn: c.widthIn, heightIn: c.heightIn, font: false }));
    expect(checkCover(multi, { trim: '6x9', paper: 'white', interiorPages: 200 }).map((i) => i.code)).toContain('COVER_PAGES');
  });
});
