import { PDFDocument, StandardFonts } from 'pdf-lib';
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

describe('KDP preflight rules', () => {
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
