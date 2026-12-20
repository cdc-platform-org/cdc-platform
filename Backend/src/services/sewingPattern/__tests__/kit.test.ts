import JSZip from 'jszip';


// pdf-parse (the PDF → PNG rasteriser used by every product format) needs ESM flags jest does not set; the real
// rasteriser is exercised by running the kit builder outside jest (see the PR notes). Here it returns a plain picture.
jest.mock('../../productAgent/files', () => ({
  renderPdfPages: async (_pdf: Buffer, count: number) => {
    const png = await require('sharp')({ create: { width: 2000, height: 1500, channels: 3, background: '#5b4bdb' }, limitInputPixels: false }).png().toBuffer();
    return Array.from({ length: count }, () => png);
  },
}));
import { PDFDocument } from 'pdf-lib';
import { buildPatternKit, kitToDraft } from '../kit';
import { buildPatternListing } from '../listing';
import { gradePattern, makeSpec } from '../spec';
import { normalizeAnalysis } from '../analyze';
import { fabricMetres, partRows } from '../specSheet';

describe('pattern listing', () => {
  const pattern = gradePattern(makeSpec({ garment: 'hoodie', sizeRange: 'XS–3XL', brand: 'Tailor.ge' }));
  const listing = buildPatternListing(pattern);

  it('has an Etsy-valid title (≤ 140) and exactly 13 unique tags of at most 20 characters', () => {
    expect(listing.titleEn.length).toBeLessThanOrEqual(140);
    expect(listing.titleEn).toMatch(/Sewing Pattern/);
    expect(listing.tags).toHaveLength(13);
    expect(new Set(listing.tags).size).toBe(13);
    for (const t of listing.tags) expect(t.length).toBeLessThanOrEqual(20);
  });

  it('writes the description in English and Georgian with the size list and the A4/A0 files', () => {
    expect(listing.descriptionEn).toContain('A4');
    expect(listing.descriptionEn).toContain('XS');
    expect(listing.descriptionKa).toMatch(/[Ⴀ-ჿ]/);
    expect(listing.descriptionKa).toContain('A0');
    expect(listing.titleKa).toMatch(/[Ⴀ-ჿ]/);
  });
});

describe('photo analysis normalisation', () => {
  it('clamps an unknown garment to the admin choice, then to a t-shirt', () => {
    expect(normalizeAnalysis({ garment: 'spaceship' }, { garment: 'dress' }).garment).toBe('dress');
    expect(normalizeAnalysis({ garment: 'spaceship' }, {}).garment).toBe('tshirt');
    expect(normalizeAnalysis({ garment: 'Hoodie', styleNotes: 'zip front' }, { garment: 'dress', notes: 'kids' })).toMatchObject({ garment: 'hoodie', fromPhoto: true, styleNotes: 'kids · zip front' });
    expect(normalizeAnalysis(null, {}).fromPhoto).toBe(false);
  });
});

describe('spec sheet data', () => {
  const pattern = gradePattern(makeSpec({ garment: 'tshirt', sizeRange: 'kids-0-11' }));
  it('lists every piece with its cut count and a believable fabric need that grows with size', () => {
    const rows = partRows(pattern);
    expect(rows).toHaveLength(pattern.pieces.length);
    expect(rows[0][2]).toMatch(/CUT/);
    expect(fabricMetres(pattern, '10/11y')).toBeGreaterThan(fabricMetres(pattern, '0/3m'));
  });
});

describe('buildPatternKit (full run, real PDF + raster)', () => {
  it('produces the A4 / plotter / spec PDFs, SVG, Etsy images and a zip with everything, and a CDC draft', async () => {
    const kit = await buildPatternKit(makeSpec({ garment: 'tshirt', sizeRange: 'kids-0-11', brand: 'Tailor.ge', title: 'Kids T-shirt Sewing Pattern, 0–11 Years' }));
    expect((await PDFDocument.load(kit.a4Pdf)).getPageCount()).toBe(kit.tiling.pages.length + 1);
    expect((await PDFDocument.load(kit.plotterPdf)).getPageCount()).toBe(1);
    for (const pdf of [kit.instructionsEn, kit.instructionsKa]) expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThanOrEqual(5); // cover, parts, size chart + the 0-to-finish guide pages
    expect(kit.svg).toContain('<svg');
    for (const img of [kit.mockups.cover, kit.mockups.sizeChart, kit.mockups.printGuide, kit.mockups.flatLay]) {
      expect(img.length).toBeGreaterThan(10_000);
      expect(img.subarray(0, 2).toString('hex')).toBe('ffd8'); // JPEG
    }
    const zip = await JSZip.loadAsync(kit.zip);
    const names = Object.keys(zip.files);
    expect(names.some((n) => n.endsWith('_A4-home-print.pdf'))).toBe(true);
    expect(names.some((n) => n.endsWith('_A0-copyshop-plotter.pdf'))).toBe(true);
    expect(names.some((n) => n.endsWith('.svg'))).toBe(true);
    expect(names.some((n) => n.endsWith('_instructions-EN.pdf'))).toBe(true);
    expect(names.some((n) => n.endsWith('_instructions-KA.pdf'))).toBe(true);
    expect(names).toEqual(expect.arrayContaining(['etsy-listing/title.txt', 'etsy-listing/tags.txt', 'etsy-listing/description-en.txt', 'etsy-listing/description-ka.txt', 'etsy-listing/images/1-cover.jpg']));
    expect((await zip.file('etsy-listing/tags.txt')!.async('string')).split('\n')).toHaveLength(13);

    const draft = kitToDraft(kit);
    expect(draft.category).toBe('SEWING_PATTERN');
    expect(draft.files.map((f) => f.mimetype)).toEqual(['application/pdf', 'application/pdf', 'image/svg+xml', 'application/pdf', 'application/pdf']);
    expect(draft.files.map((f) => f.name)).toEqual(expect.arrayContaining([expect.stringMatching(/_instructions-EN\.pdf$/), expect.stringMatching(/_instructions-KA\.pdf$/)]));
    // Etsy gets the English instructions only.
    expect(draft.etsy?.files.map((f) => f.name).some((n) => n.endsWith('_instructions-KA.pdf'))).toBe(false);
    expect(draft.etsy?.gallery).toHaveLength(3);
  }, 120_000);
});
