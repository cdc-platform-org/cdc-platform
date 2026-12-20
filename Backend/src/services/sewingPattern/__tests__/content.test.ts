// Size chart, 0-to-finish guide and the admin-edit flow: edits made once must reach every output (all three PDFs, SVG, ZIP, listing).
import JSZip from 'jszip';

jest.mock('../../productAgent/files', () => ({
  renderPdfPages: async (_pdf: Buffer, count: number) => {
    const png = await require('sharp')({ create: { width: 2000, height: 1500, channels: 3, background: '#5b4bdb' }, limitInputPixels: false }).png().toBuffer();
    return Array.from({ length: count }, () => png);
  },
}));
import { PDFDocument } from 'pdf-lib';
import { applyContentToPattern, buildContent, contentSchema, mergeContent } from '../content';
import { normalizeAnalysis } from '../analyze';
import { buildPatternKit, kitToDraft } from '../kit';
import * as sizeChartModule from '../sizeChart';
import { buildSizeChart, chartTable, cmToIn } from '../sizeChart';
import { gradePattern, makeSpec } from '../spec';
import { GARMENT_TYPES } from '../types';

const KA = /[Ⴀ-ჿ]/;

describe('garment-specific size chart (cm + inch)', () => {
  it('shows the columns that matter for each garment', () => {
    const keys = (g: string) => buildSizeChart(makeSpec({ garment: g, sizeRange: 'adult-xs-3xl' })).columns.map((c) => c.key);
    expect(keys('hat')).toEqual(expect.arrayContaining(['head', 'brim']));
    expect(keys('trousers')).toEqual(expect.arrayContaining(['waist', 'hip', 'rise', 'outseam']));
    expect(keys('tshirt')).toEqual(expect.arrayContaining(['chest', 'sleeve', 'length']));
    expect(keys('scarf')).toEqual(['total', 'width']);
    expect(keys('skirt')).not.toContain('chest');
  });

  it.each(GARMENT_TYPES)('%s: one row per size, every value positive, inches = cm / 2.54', (garment) => {
    const spec = makeSpec({ garment, sizeRange: 'kids-0-11' });
    const chart = buildSizeChart(spec);
    expect(chart.rows.map((r) => r.size)).toEqual(spec.sizes);
    for (const r of chart.rows) {
      expect(r.cm).toHaveLength(chart.columns.length);
      for (const v of r.cm) expect(v).toBeGreaterThan(0);
    }
    const t = chartTable(chart, 'en');
    expect(t.rows[0][1]).toBe(`${chart.rows[0].cm[0].toFixed(1)} / ${cmToIn(chart.rows[0].cm[0]).toFixed(1)}`);
  });

  it('uses the 15 kids sizes, and women / men ranges give different bodies', () => {
    const kids = makeSpec({ garment: 'tshirt', sizeRange: 'kids' });
    expect(kids.sizes).toHaveLength(15);
    const women = buildSizeChart(makeSpec({ garment: 'tshirt', sizeRange: 'women' }));
    const men = buildSizeChart(makeSpec({ garment: 'tshirt', sizeRange: 'men' }));
    expect(women.rows.map((r) => r.size)).toEqual(['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL']);
    expect(men.rows.map((r) => r.size)).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL']);
    expect(men.rows[0].cm[1]).toBeGreaterThan(women.rows[0].cm[1]); // S: men's chest > women's
  });
});

describe('0-to-finish sewing guide', () => {
  it.each(GARMENT_TYPES)('%s: fabric + yardage per size, notions, cutting notes and numbered steps in EN and KA', (garment) => {
    const pattern = gradePattern(makeSpec({ garment, sizeRange: 'adult-xs-3xl' }));
    const { guide } = buildContent(pattern);
    expect(guide.fabric.recommended.length).toBeGreaterThan(0);
    expect(guide.fabric.yardage.map((y) => y.size)).toEqual(pattern.spec.sizes);
    expect(guide.fabric.yardage[guide.fabric.yardage.length - 1].metres).toBeGreaterThanOrEqual(guide.fabric.yardage[0].metres);
    expect(guide.fabric.yardage[0].yards).toBeCloseTo(guide.fabric.yardage[0].metres / 0.9144, 0);
    expect(guide.notions.length).toBeGreaterThan(1);
    expect(guide.cutting.length).toBeGreaterThanOrEqual(4);
    expect(guide.steps.length).toBeGreaterThanOrEqual(3);
    for (const s of [...guide.steps, ...guide.notions, ...guide.cutting]) {
      expect(s.en.length).toBeGreaterThan(5);
      expect(s.ka).toMatch(KA);
    }
  });
  it('knit garments state the required stretch; wovens do not', () => {
    expect(buildContent(gradePattern(makeSpec({ garment: 'tshirt' }))).guide.fabric.stretch?.en).toMatch(/30%/);
    expect(buildContent(gradePattern(makeSpec({ garment: 'shirt' }))).guide.fabric.stretch).toBeNull();
  });
  it('a t-shirt guide follows the real construction order (shoulders → neckband → sleeves → sides → hem)', () => {
    const en = buildContent(gradePattern(makeSpec({ garment: 'tshirt' }))).guide.steps.map((s) => s.en.toLowerCase());
    const at = (re: RegExp) => en.findIndex((s) => re.test(s));
    expect(at(/shoulder seams/)).toBeLessThan(at(/neck binding/));
    expect(at(/neck binding/)).toBeLessThan(at(/sleeve centre notch/));
    expect(at(/sleeve centre notch/)).toBeLessThan(at(/each side seam/));
    expect(at(/each side seam/)).toBeLessThan(at(/fold the hem up/));
  });
});

describe('kids detection and overrides from the photo analysis', () => {
  it('a children\'s garment photo picks kids 0–11; the admin\'s own range wins; unknown falls back to kids', () => {
    expect(normalizeAnalysis({ garment: 'tshirt', audience: 'kids' }, {}).sizeRange).toBe('kids-0-11');
    expect(normalizeAnalysis({ garment: 'tshirt', audience: 'men' }, {}).sizeRange).toBe('men-s-3xl');
    expect(normalizeAnalysis({ garment: 'tshirt', audience: 'women' }, {}).sizeRange).toBe('adult-xs-3xl');
    expect(normalizeAnalysis({ garment: 'tshirt', audience: 'kids' }, { sizeRange: 'women' }).sizeRange).toBe('adult-xs-3xl');
    expect(normalizeAnalysis({ garment: 'tshirt' }, {}).sizeRange).toBe('kids-0-11');
  });
});

describe('admin edits (mergeContent)', () => {
  const base = buildContent(gradePattern(makeSpec({ garment: 'tshirt', sizeRange: 'kids-0-11', brand: 'Tailor.ge' })));
  it('keeps the draft where nothing is edited and replaces what is', () => {
    const edits = contentSchema.parse({ meta: { title: 'My Tee', brand: 'My Shop' }, parts: [{ id: 'front', nameEn: 'Tee front', nameKa: 'წინა მხარე', cutCount: 2 }, { id: 'ghost', nameEn: 'x', nameKa: 'x', cutCount: 1 }] });
    const merged = mergeContent(base, edits);
    expect(merged.meta).toEqual({ title: 'My Tee', brand: 'My Shop' });
    expect(merged.parts.find((p) => p.id === 'front')).toMatchObject({ nameEn: 'Tee front', cutCount: 2 });
    expect(merged.parts.some((p) => p.id === 'ghost')).toBe(false);
    expect(merged.guide).toEqual(base.guide);
  });
  it('clamps tags to 13 unique ≤ 20 chars and pads/truncates chart rows to the column count', () => {
    const tags = Array.from({ length: 13 }, (_, i) => `tag number ${i} that is far too long to keep`);
    // (the HTTP schema would already reject >20-char tags; mergeContent clamps as a second line of defence, e.g. for saved content)
    const merged = mergeContent(base, { listing: { tags: [...tags, 'a', 'a'] }, sizeChart: { columns: [{ key: 'c', en: 'Chest', ka: 'მკერდი' }], rows: [{ size: '4y', cm: [57, 99, 100] }, { size: '5y', cm: [] }] } } as never);
    expect(merged.listing.tags.length).toBeLessThanOrEqual(13);
    for (const t of merged.listing.tags) expect(t.length).toBeLessThanOrEqual(20);
    expect(merged.sizeChart.rows).toEqual([{ size: '4y', cm: [57] }, { size: '5y', cm: [0] }]);
  });
  it('refuses oversized or malformed edits', () => {
    expect(contentSchema.safeParse({ guide: { steps: Array.from({ length: 41 }, () => ({ en: 'x', ka: 'x' })) } }).success).toBe(false);
    expect(contentSchema.safeParse({ sizeChart: { columns: [], rows: [] } }).success).toBe(false);
    expect(contentSchema.safeParse({ parts: [{ id: 'front', nameEn: 'x', nameKa: 'x', cutCount: 0 }] }).success).toBe(false);
  });
  it('applies title, brand, part names and cut counts to the pattern that gets drawn', () => {
    const pattern = gradePattern(makeSpec({ garment: 'tshirt' }));
    const merged = mergeContent(buildContent(pattern), contentSchema.parse({ meta: { brand: 'Atelier X' }, parts: [{ id: 'back', nameEn: 'Back panel', nameKa: 'ზურგი', cutCount: 3 }] }));
    const applied = applyContentToPattern(pattern, merged);
    expect(applied.spec.brand).toBe('Atelier X');
    expect(applied.pieces.find((p) => p.id === 'back')).toMatchObject({ nameEn: 'Back panel', cut: { count: 3 } });
  });
});

describe('edited content flows into every output', () => {
  it('the size chart is drawn in the cover PDF, the A4 assembly sheet and the A0 sheet, and edits reach the zip, SVG and CDC draft', async () => {
    const spy = jest.spyOn(sizeChartModule, 'chartPrims');
    const spec = makeSpec({ garment: 'trousers', sizeRange: 'kids-0-11', brand: 'Tailor.ge' });
    const draft = buildContent(gradePattern(spec));
    const row = draft.sizeChart.rows[3];
    const edited = JSON.parse(JSON.stringify(draft.sizeChart));
    edited.rows[3].cm[0] = 99.9; // admin corrects one cell
    const edits = contentSchema.parse({
      meta: { title: 'Edited Trousers Pattern', brand: 'Edited Brand' },
      parts: [{ id: 'leg-front', nameEn: 'Edited front leg', nameKa: 'რედაქტირებული წინა ტოტი', cutCount: 2 }],
      sizeChart: edited,
      guide: { steps: [{ en: 'EDITED STEP ONE: wash the fabric.', ka: 'რედაქტირებული ნაბიჯი ერთი.' }, { en: 'EDITED STEP TWO: finish.', ka: 'რედაქტირებული ნაბიჯი ორი.' }] },
      listing: { titleEn: 'Edited Etsy Title Trousers Pattern', titleKa: 'რედაქტირებული სათაური', tags: ['edited tag one'], descriptionEn: 'Edited description EN', descriptionKa: 'რედაქტირებული აღწერა', priceGel: 21, etsyUsd: 8.5 },
    });
    const kit = await buildPatternKit(spec, edits);

    // chart drawn with the edited cell by four renderers (A0 header, A4 assembly page, EN and KA instruction PDFs)
    const withEdit = spy.mock.calls.filter(([chart]) => chart.rows[3].cm[0] === 99.9);
    expect(withEdit.length).toBe(4);
    expect(withEdit.map((c) => c[4]?.lang ?? 'both').sort()).toEqual(['both', 'both', 'en', 'ka']);
    const widths = new Set(withEdit.map((c) => c[3]));
    expect(widths.size).toBeGreaterThanOrEqual(2); // different layouts: header block, full A4 width, cover page
    expect(row.cm[0]).not.toBe(99.9);

    // all three PDFs exist and the cover PDF now carries the guide pages (edited step count: 2 steps still fits on the guide page)
    expect((await PDFDocument.load(kit.plotterPdf)).getPageCount()).toBe(1);
    expect((await PDFDocument.load(kit.a4Pdf)).getPageCount()).toBe(kit.tiling.pages.length + 1);
    expect((await PDFDocument.load(kit.instructionsEn)).getPageCount()).toBeGreaterThanOrEqual(4);
    expect((await PDFDocument.load(kit.instructionsKa)).getPageCount()).toBeGreaterThanOrEqual(4);

    // SVG (A0 sheet) prints the edited brand, part name and chart value
    expect(kit.svg).toContain('Edited Brand');
    expect(kit.svg).toContain('Edited front leg');
    expect(kit.svg).toContain('99.9 / 39.3');

    // ZIP: size chart, English + Georgian guide and Etsy copy are the edited ones
    const zip = await JSZip.loadAsync(kit.zip);
    const text = async (p: string) => zip.file(p)!.async('string');
    expect(await text('etsy-listing/title.txt')).toBe('Edited Etsy Title Trousers Pattern');
    expect(await text('etsy-listing/tags.txt')).toBe('edited tag one');
    expect(await text('etsy-listing/description-en.txt')).toBe('Edited description EN');
    expect(await text('etsy-listing/size-chart.txt')).toContain('99.9 / 39.3');
    const guideEn = await text('etsy-listing/sewing-guide-en.txt');
    expect(guideEn).toContain('1. EDITED STEP ONE');
    expect(guideEn).toContain('2. EDITED STEP TWO');
    expect(guideEn).not.toContain('Press the finished');
    expect(await text('etsy-listing/sewing-guide-ka.txt')).toContain('რედაქტირებული ნაბიჯი ორი.');
    expect(Object.keys(zip.files).some((f) => f.startsWith('edited-brand-'))).toBe(true);

    // CDC draft uses the edited store copy and price
    const d = kitToDraft(kit);
    expect(d.titleEn).toBe('Edited Etsy Title Trousers Pattern');
    expect(d.titleKa).toBe('რედაქტირებული სათაური');
    expect(d.descriptionKa).toBe('რედაქტირებული აღწერა');
    expect(d.priceGel).toBe(21);
    spy.mockRestore();
  }, 180_000);

  it('without edits the zip still contains the default size chart and both guide languages', async () => {
    const kit = await buildPatternKit(makeSpec({ garment: 'hat', sizeRange: 'women', brand: 'Tailor.ge' }));
    const zip = await JSZip.loadAsync(kit.zip);
    expect(await zip.file('etsy-listing/size-chart.txt')!.async('string')).toMatch(/Head circ\./);
    expect(await zip.file('etsy-listing/sewing-guide-ka.txt')!.async('string')).toMatch(KA);
    expect(kit.content.sizeChart.rows).toHaveLength(7);
  }, 120_000);
});
