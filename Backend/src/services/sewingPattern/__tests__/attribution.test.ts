// Brand / creator / studio credit: defaults, overrides and the exact lines, carried through the photo-flow spec into the
// A4 / plotter PDFs; and the instruction PDFs split by language (EN = no Georgian at all, KA = Georgian copy + its credit).
import { PDFDocument } from 'pdf-lib';
import { DEFAULT_ATTRIBUTION, attributionLine, resolveAttribution } from '../attribution';
import { buildContent } from '../content';
import { buildSheetDrawing } from '../drawing';
import { PdfFonts, renderPlotterPdf, renderTiledA4Pdf } from '../pdf';
import { gradePattern, makeSpec } from '../spec';
import { renderSpecPdf } from '../specSheet';

const GEORGIAN = /[\u10a0-\u10ff\u1c90-\u1cbf]/;

describe('attribution defaults', () => {
  it('fills blank or missing fields with cdc.org.ge / Mania Vashakidze / Targo Mania', () => {
    expect(DEFAULT_ATTRIBUTION).toEqual({ studio: 'cdc.org.ge', creator: 'Mania Vashakidze', organization: 'Targo Mania' });
    expect(resolveAttribution(undefined)).toEqual(DEFAULT_ATTRIBUTION);
    expect(resolveAttribution({ creator: '  ', organization: 'Atelier A' })).toEqual({ ...DEFAULT_ATTRIBUTION, organization: 'Atelier A' });
  });

  it('prints the agreed lines for tiles, English and Georgian documents', () => {
    expect(attributionLine(DEFAULT_ATTRIBUTION, 'tile')).toBe('Targo Mania · Created by Mania Vashakidze · Produced by cdc.org.ge Studio');
    expect(attributionLine(DEFAULT_ATTRIBUTION, 'en')).toBe('Digital pattern produced by cdc.org.ge Studio · Created by Mania Vashakidze · Targo Mania');
    expect(attributionLine(DEFAULT_ATTRIBUTION, 'ka')).toBe('ციფრული თარგი დამზადებულია cdc.org.ge-ის სტუდიოს მიერ · ავტორი: Mania Vashakidze · Targo Mania');
  });

  it('makeSpec resolves the credit, so every generated pattern carries it', () => {
    expect(makeSpec({ garment: 'tshirt' }).attribution).toEqual(DEFAULT_ATTRIBUTION);
    expect(makeSpec({ garment: 'tshirt', attribution: { creator: 'Ana' } }).attribution?.creator).toBe('Ana');
  });
});

describe('credit in the generated pattern PDFs', () => {
  const pattern = gradePattern(makeSpec({ garment: 'joggers', sizeRange: 'adult-xs-3xl', brand: 'Targo Mania' }));
  const content = buildContent(pattern);

  // Every string the PDF font engine draws (page text), per document.
  async function drawnTexts(render: () => Promise<Buffer>): Promise<{ texts: string[]; pdf: Buffer }> {
    const spy = jest.spyOn(PdfFonts.prototype, 'draw');
    try {
      const pdf = await render();
      return { texts: spy.mock.calls.map((c) => c[1] as string), pdf };
    } finally {
      spy.mockRestore();
    }
  }

  it('A4 tiles carry the footer credit, the plotter sheet its corner block, and both the metadata', async () => {
    const a4 = await drawnTexts(async () => (await renderTiledA4Pdf(buildSheetDrawing(pattern), 'Joggers', 'Targo Mania', content.sizeChart, pattern.spec.attribution)).pdf);
    expect(a4.texts.filter((t) => t === attributionLine(DEFAULT_ATTRIBUTION, 'tile')).length).toBeGreaterThan(2); // every tile + the assembly page
    const plotter = await drawnTexts(() => renderPlotterPdf(buildSheetDrawing(pattern, undefined, content.sizeChart), 'Joggers', 'Targo Mania', pattern.spec.attribution));
    expect(plotter.texts).toEqual(expect.arrayContaining(['Targo Mania', 'Created by · ავტორი: Mania Vashakidze', 'Produced by cdc.org.ge Studio · cdc.org.ge-ის სტუდია']));
    for (const pdf of [a4.pdf, plotter.pdf]) {
      const doc = await PDFDocument.load(pdf, { updateMetadata: false });
      expect(doc.getAuthor()).toBe('Mania Vashakidze');
      expect(doc.getCreator()).toBe('cdc.org.ge Studio');
    }
  }, 120_000);

  it('the English instructions contain no Georgian character and end every page with the English credit', async () => {
    const { texts, pdf } = await drawnTexts(() => renderSpecPdf(pattern, content, 'en'));
    expect(texts.length).toBeGreaterThan(50);
    expect(texts.filter((t) => GEORGIAN.test(t))).toEqual([]);
    const pages = (await PDFDocument.load(pdf)).getPageCount();
    expect(texts.filter((t) => t === attributionLine(DEFAULT_ATTRIBUTION, 'en'))).toHaveLength(pages);
  }, 120_000);

  it('the Georgian instructions are written in Georgian and carry the Georgian credit on every page', async () => {
    const { texts, pdf } = await drawnTexts(() => renderSpecPdf(pattern, content, 'ka'));
    const pages = (await PDFDocument.load(pdf)).getPageCount();
    expect(texts.filter((t) => t === attributionLine(DEFAULT_ATTRIBUTION, 'ka'))).toHaveLength(pages);
    expect(texts).toEqual(expect.arrayContaining(['ქსოვილი და ფურნიტურა', 'ნაწილების სია']));
    // English headings and step copy never appear in the Georgian file.
    for (const en of ['PARTS LIST', 'FABRIC & NOTIONS', 'SEW IT FROM SCRATCH']) expect(texts).not.toContain(en);
    expect(texts.join(' ')).not.toMatch(/Fold each rib ankle cuff/);
    expect(texts.join(' ')).toMatch(/პირისპირ/);
  }, 120_000);
});
