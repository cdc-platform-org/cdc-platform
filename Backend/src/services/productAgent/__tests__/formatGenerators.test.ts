// New format generators with AI, mockups and rendering mocked: store image
// counts (5–7 per product), file names/sizes, vector ZIPs, coloring-book
// page count and budget stop. Real sharp work runs on small fixtures.
import sharp from 'sharp';
import JSZip from 'jszip';
import { generateArtwork, RunCost, writeJson } from '../ai';
import { getProductAgentSettings, getSpendSummary } from '../settings';
import { generatePrints } from '../generators/prints';
import { generateMugWrap, generateTshirtPng } from '../generators/pod';
import { generateStickerSheet } from '../generators/stickers';
import { generateColoringBook } from '../generators/coloringBook';
import { buildVectorZip } from '../formats/vectorPack';
import type { GeneratorContext } from '../generators/shared';

jest.mock('../ai', () => ({ ...jest.requireActual('../ai'), writeJson: jest.fn(), generateArtwork: jest.fn() }));
jest.mock('../mockups', () => ({
  wallMockup: jest.fn(async () => Buffer.from('wall')),
  productMockup: jest.fn(async () => Buffer.from('product')),
  flatLayMockup: jest.fn(async () => Buffer.from('flat')),
}));
jest.mock('../formats/sizeGuide', () => ({
  listingCover: jest.fn(async () => Buffer.from('cover')),
  sizeGuideInfographic: jest.fn(async () => Buffer.from('guide-img')),
  sizeGuidePdf: jest.fn(async () => Buffer.from('%PDF-guide')),
  textureCloseUp: jest.fn(async () => Buffer.from('close-up')),
}));
jest.mock('../files', () => ({
  ...jest.requireActual('../files'),
  printPdfFromArtwork: jest.fn(async () => Buffer.from('%PDF-print')),
  // A real (tiny) PNG: the coloring cover is embedded into the print PDFs.
  renderPdfPages: jest.fn(async () => [await jest.requireActual('sharp')({ create: { width: 20, height: 26, channels: 3, background: '#ffffff' } }).png().toBuffer()]),
}));
// The English (Etsy) set is unit-tested on its own (etsyAssets.test.ts); here
// we only check what each generator hands to it.
jest.mock('../formats/etsyAssets', () => ({
  finishEtsyAssets: jest.fn(async (i: { title: string; files: Array<{ name: string }> }) => ({ locale: 'en', cover: Buffer.from('c'), gallery: [], files: i.files, texts: [i.title] })),
}));
jest.mock('../template/renderPdf', () => ({ renderTemplatePdf: jest.fn(async () => Buffer.from('%PDF-cover')) }));
jest.mock('../settings', () => ({ getProductAgentSettings: jest.fn(), getSpendSummary: jest.fn() }));

jest.setTimeout(90_000);
const art = jest.mocked(generateArtwork);
const json = jest.mocked(writeJson);

let disc: Buffer;
let lineArt: Buffer;
beforeAll(async () => {
  disc = await sharp(Buffer.from('<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/><circle cx="128" cy="128" r="70" fill="#2a7" stroke="#111" stroke-width="6"/></svg>')).png().toBuffer();
  lineArt = await sharp(Buffer.from('<svg width="200" height="300" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/><circle cx="100" cy="150" r="60" fill="none" stroke="#000" stroke-width="8"/></svg>')).png().toBuffer();
});

const ctx = (category: GeneratorContext['category'], options?: GeneratorContext['options']): GeneratorContext => ({
  cost: new RunCost(),
  quality: 'medium',
  theme: { theme: 'cozy winter', bestSellers: [], recentTitles: [], lessons: [] },
  category,
  priceGel: 10,
  options,
});
const intro = 'A cozy collection that fits any modern home and makes a lovely gift.';

beforeEach(() => {
  art.mockReset();
  json.mockReset();
  art.mockImplementation(async () => disc);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('Set of 3 prints: 5 ratios x 3 named by size, a size guide, 7 store images', async () => {
  json.mockResolvedValueOnce({
    collectionNameKa: 'ზამთრის ნაკრები', collectionNameEn: 'Winter Set', introKa: intro, introEn: intro, orientation: 'portrait', room: 'living', styleNotes: 'soft watercolour winter',
    artworks: [1, 2, 3].map((i) => ({ nameEn: `Snow ${i}`, prompt: 'a calm snowy landscape with pine trees and soft light, watercolour' })),
  });
  const d = await generatePrints(ctx('PRINTS'));
  const pdfs = d.files.filter((f) => f.name !== 'size-guide.pdf');
  expect(pdfs).toHaveLength(15);
  expect(pdfs.map((f) => f.name)).toContain('01-snow-1_2x3_4800x7200px_300dpi.pdf');
  expect(pdfs.map((f) => f.name)).toContain('03-snow-3_11x14_3300x4200px_300dpi.pdf');
  expect(pdfs.map((f) => f.name)).toContain('02-snow-2_ISO_4961x7016px_300dpi.pdf');
  expect(d.files.some((f) => f.name === 'size-guide.pdf')).toBe(true);
  expect(1 + d.gallery.length).toBe(7);
  expect(art.mock.calls.every((c) => c[1].strictQa === true && c[1].qa === 'art')).toBe(true);
  // English Etsy set: the print PDFs only (no bilingual size guide).
  expect(d.etsy?.locale).toBe('en');
  expect(d.etsy!.files).toHaveLength(15);
  expect(d.etsy!.files.every((f) => !/[Ⴀ-ჿ]/.test(f.name))).toBe(true);
});

it('T-shirt PNG: 4500x5400 transparent 300 DPI file and 5 store images', async () => {
  json.mockResolvedValueOnce({ nameKa: 'მთები', nameEn: 'Mountain Badge', introKa: intro, introEn: intro, prompt: 'retro mountain badge with sun rays, bold flat colours, clean outline' });
  const d = await generateTshirtPng(ctx('TSHIRT_PNG'));
  const png = d.files.find((f) => f.name.endsWith('.png'))!;
  expect(png.name).toBe('mountain-badge_tshirt_4500x5400px_300dpi_transparent.png');
  const meta = await sharp(png.buffer).metadata();
  expect(meta).toMatchObject({ width: 4500, height: 5400, hasAlpha: true, density: 300 });
  expect(1 + d.gallery.length).toBe(5);
  expect(art.mock.calls[0][1]).toMatchObject({ qa: 'pod', strictQa: true });
});

it('Mug wrap: 11 oz and 15 oz files at the template sizes', async () => {
  json.mockResolvedValueOnce({ nameKa: 'ლიმონები', nameEn: 'Lemon Wrap', introKa: intro, introEn: intro, prompt: 'watercolour lemons and leaves in a seamless horizontal pattern' });
  const d = await generateMugWrap(ctx('MUG_WRAP'));
  const sizes = await Promise.all(d.files.filter((f) => f.name.endsWith('.png')).map(async (f) => sharp(f.buffer).metadata()));
  expect(sizes.map((m) => [m.width, m.height])).toEqual([[2700, 1050], [2850, 1200]]);
  expect(1 + d.gallery.length).toBe(5);
});

it('Sticker sheet: PNGs, Letter + A4 sheets, vector ZIP, 5 store images', async () => {
  json.mockResolvedValueOnce({
    nameKa: 'შემოდგომა', nameEn: 'Cozy Autumn', introKa: intro, introEn: intro, style: 'cute flat style, thick outline',
    stickers: Array.from({ length: 8 }, (_, i) => ({ nameEn: `Leaf ${i + 1}`, prompt: 'a cute autumn leaf with a smile' })),
  });
  const d = await generateStickerSheet(ctx('STICKER_SHEET'));
  const names = d.files.map((f) => f.name);
  expect(names.filter((n) => n.endsWith('.png'))).toHaveLength(8);
  expect(names).toEqual(expect.arrayContaining(['cozy-autumn_sticker-sheet_Letter.pdf', 'cozy-autumn_sticker-sheet_A4.pdf', 'cozy-autumn_vector-svg-eps-pdf.zip']));
  expect(d.files.length).toBeLessThanOrEqual(21); // publish.ts limit
  expect(1 + d.gallery.length).toBe(5);
  const zip = await JSZip.loadAsync(d.files.find((f) => f.name.endsWith('.zip'))!.buffer);
  expect(Object.keys(zip.files).filter((n) => n.startsWith('svg/') && n.endsWith('.svg'))).toHaveLength(8);
});

describe('Coloring book', () => {
  const brief = (pages: number) => ({
    titleKa: 'ზამთრის სახლები', titleEn: 'Cozy Winter Houses', introKa: intro, introEn: intro, audience: 'adults', style: 'bold and easy thick outlines', coverPrompt: 'a cozy winter village at dusk with warm windows and snow',
    pages: Array.from({ length: pages }, (_, i) => ({ subject: `cozy house number ${i + 1} in the snow` })),
  });

  it('makes the requested page count with strict coloring QA, Letter/A4 PDFs, vector ZIP and 6 store images', async () => {
    jest.mocked(getProductAgentSettings).mockResolvedValue({ monthlyBudgetUsd: 300 } as never);
    jest.mocked(getSpendSummary).mockResolvedValue({ todayUsd: 0, monthUsd: 10, monthProducts: 0 });
    art.mockImplementation(async (_c, p) => (p.qa === 'coloring' ? lineArt : disc));
    json.mockResolvedValueOnce(brief(10));
    const d = await generateColoringBook(ctx('COLORING_BOOK', { pageCount: 10 }));
    expect(art.mock.calls.filter((c) => c[1].qa === 'coloring' && c[1].strictQa)).toHaveLength(10);
    expect(d.files.map((f) => f.name)).toEqual(['cozy-winter-houses_coloring-book_Letter.pdf', 'cozy-winter-houses_coloring-book_A4.pdf', 'size-guide.pdf', 'cozy-winter-houses_vector-svg-eps-pdf_png.zip']);
    expect(1 + d.gallery.length).toBe(6);
    expect(d.titleEn).toContain('10 Pages');
  });

  it('refuses before any spend when the book would pass the monthly budget', async () => {
    jest.mocked(getProductAgentSettings).mockResolvedValue({ monthlyBudgetUsd: 300 } as never);
    jest.mocked(getSpendSummary).mockResolvedValue({ todayUsd: 0, monthUsd: 299, monthProducts: 0 });
    await expect(generateColoringBook(ctx('COLORING_BOOK', { pageCount: 50 }))).rejects.toThrow(/budget/);
    expect(json).not.toHaveBeenCalled();
    expect(art).not.toHaveBeenCalled();
  });
});

it('vector ZIP holds SVG, EPS, PDF (and PNG) per page', async () => {
  const zip = await JSZip.loadAsync(await buildVectorZip([{ name: 'page-01', png: lineArt }], 'lineart', { includePng: true }));
  expect(Object.keys(zip.files).sort()).toEqual(['README.txt', 'eps/', 'eps/page-01.eps', 'pdf/', 'pdf/page-01.pdf', 'png/', 'png/page-01.png', 'svg/', 'svg/page-01.svg'].filter((n) => zip.files[n]));
  expect(await zip.file('svg/page-01.svg')!.async('string')).toContain('viewBox="0 0 200 300"');
});
