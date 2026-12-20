// Same stand-in as kit.test.ts: the real PDF -> PNG rasteriser needs ESM flags jest does not set.
jest.mock('../../productAgent/files', () => ({
  renderPdfPages: async (_pdf: Buffer, count: number) => {
    const png = await require('sharp')({ create: { width: 2000, height: 1500, channels: 3, background: '#5b4bdb' }, limitInputPixels: false }).png().toBuffer();
    return Array.from({ length: count }, () => png);
  },
}));
import { PDFDocument } from 'pdf-lib';
import { buildPatternKit } from '../kit';
import { buildPieces } from '../garments';
import { bbox, flatten } from '../geometry';
import { gradePattern, isGarment, makeSpec, GARMENT_LABELS } from '../spec';
import { GARMENT_TYPES } from '../types';
import { sizesFor } from '../sizes';
import { buildGuide } from '../guide';
import { STEP, STEP_ORDER, NOTIONS } from '../guideText';
import { buildSizeChart } from '../sizeChart';
import { flatSketch, flatSketchMarks } from '../flatSketch';
import { stepKeyFor } from '../stepDiagrams';
import { buildPatternListing } from '../listing';
import { fabricAdvice } from '../specSheet';
import { normalizeAnalysis } from '../analyze';

const NEW = ['sweatshirt', 'joggers', 'tracksuit'] as const;
const ids = (garment: (typeof NEW)[number], range: 'kids-0-11' | 'adult-xs-3xl' = 'adult-xs-3xl') =>
  buildPieces(garment, sizesFor(range)[3]).map((p) => p.id);

describe('sportswear garments are registered', () => {
  it.each(NEW)('%s is a valid garment with labels, notions, steps and fabric advice', (g) => {
    expect(GARMENT_TYPES).toContain(g);
    expect(isGarment(g)).toBe(true);
    expect(GARMENT_LABELS[g].en.length).toBeGreaterThan(2);
    expect(GARMENT_LABELS[g].ka.length).toBeGreaterThan(2);
    expect(NOTIONS[g].length).toBeGreaterThan(1);
    expect(fabricAdvice[g].en).toHaveLength(fabricAdvice[g].ka.length);
    for (const key of STEP_ORDER[g]) expect(STEP[key]).toBeDefined();
  });

  it('uses the Georgian + English names the admin selector shows', () => {
    expect(GARMENT_LABELS.sweatshirt.ka).toBe('სვიტშერტი');
    expect(GARMENT_LABELS.joggers.ka).toBe('ჯოგერი');
    expect(GARMENT_LABELS.tracksuit.ka).toBe('სპორტული ორეული');
  });

  it('lets the photo classifier return them and rejects look-alikes', () => {
    expect(normalizeAnalysis({ garment: 'Tracksuit' }, {}).garment).toBe('tracksuit');
    expect(normalizeAnalysis({ garment: 'sweatpants' }, { garment: 'joggers' }).garment).toBe('joggers');
  });
});

describe('sweatshirt', () => {
  it('has a closed crew neck (fold front), sleeves and three rib bands', () => {
    const p = buildPieces('sweatshirt', sizesFor('adult-xs-3xl')[3]);
    expect(p.map((x) => x.id)).toEqual(['front', 'back', 'sleeve', 'neck-band', 'cuff', 'hem-band']);
    expect(p.find((x) => x.id === 'front')!.cut).toMatchObject({ count: 1, onFold: true });
    for (const id of ['neck-band', 'cuff', 'hem-band']) expect(p.find((x) => x.id === id)!.cut.fabric).toBe('rib');
    expect(p.find((x) => x.id === 'cuff')!.cut.count).toBe(2);
  });
});

describe('joggers', () => {
  const pieces = buildPieces('joggers', sizesFor('adult-xs-3xl')[3]);
  it('has legs, drawstring waist, side pockets, ankle cuffs and the optional side panel', () => {
    expect(pieces.map((x) => x.id).sort()).toEqual(['ankle-cuff', 'drawstring', 'elastic', 'leg-back', 'leg-front', 'pocket-bag', 'side-panel', 'waistband']);
    expect(pieces.find((x) => x.id === 'side-panel')!.nameEn).toMatch(/optional/i);
    expect(pieces.find((x) => x.id === 'ankle-cuff')!.cut).toMatchObject({ count: 2, fabric: 'rib' });
    expect(pieces.find((x) => x.id === 'pocket-bag')!.cut.count).toBe(4);
  });
  it('tapers to the ankle: the hem is narrower than the thigh', () => {
    const front = pieces.find((x) => x.id === 'leg-front')!;
    const xs = front.edges.flatMap((e) => e.pts.map((q) => q.x));
    const hem = front.edges[2].pts;
    expect(Math.abs(hem[0].x - hem[1].x)).toBeLessThan((Math.max(...xs) - Math.min(...xs)) * 0.6);
  });
  it('sizes the rib cuff from the real ankle opening (80% of the opening, stretched when sewn)', () => {
    for (const range of ['kids-0-11', 'adult-xs-3xl'] as const) {
      for (const sz of sizesFor(range)) {
        const ps = buildPieces('joggers', sz);
        const hem = ps.find((x) => x.id === 'leg-front')!.edges[2].pts;
        const ankle = Math.abs(hem[0].x - hem[1].x) * 2;
        const cuff = ps.find((x) => x.id === 'ankle-cuff')!;
        // The cuff strip is 80% of the ankle opening, so the rib is stretched ~25% when sewn on.
        expect(bbox(flatten(cuff.edges).pts).w).toBeCloseTo(ankle * 0.8, 3);
      }
    }
  });
});

describe('tracksuit', () => {
  it.each(['kids-0-11', 'adult-xs-3xl'] as const)('is exactly the sweatshirt plus the joggers, with unique piece ids (%s)', (range) => {
    const all = ids('tracksuit', range);
    expect(all).toEqual([...ids('sweatshirt', range), ...ids('joggers', range)]);
    expect(new Set(all).size).toBe(all.length);
  });
  it('grades both garments in one bundle across the full size range', () => {
    const pattern = gradePattern(makeSpec({ garment: 'tracksuit', sizeRange: 'men-s-3xl' }));
    expect(pattern.spec.sizes).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL']);
    expect(pattern.pieces).toHaveLength(14);
    for (const piece of pattern.pieces) expect(Object.keys(piece.cutLine)).toEqual(pattern.spec.sizes);
  });
  it('orders the steps top first, then trousers, and every step has an illustration key', () => {
    const order = STEP_ORDER.tracksuit;
    expect(order.indexOf('hemBand')).toBeLessThan(order.indexOf('crotch'));
    const guide = buildGuide(gradePattern(makeSpec({ garment: 'tracksuit', sizeRange: 'kids-0-11' })));
    expect(guide.steps).toHaveLength(order.length);
    for (const s of guide.steps) expect(stepKeyFor(s)).not.toBeNull();
    expect(guide.fabric.stretch).not.toBeNull(); // knit set
  });
});

describe('derived outputs for the new garments', () => {
  it.each(NEW)('%s: size chart, flat sketch, listing and guide work for kids and adults', (g) => {
    for (const sizeRange of ['kids-0-11', 'adult-xs-3xl', 'men-s-3xl']) {
      const spec = makeSpec({ garment: g, sizeRange });
      const chart = buildSizeChart(spec);
      expect(chart.rows).toHaveLength(spec.sizes.length);
      for (const row of chart.rows) for (const v of row.cm) expect(v).toBeGreaterThan(0);
      for (const view of ['front', 'back'] as const) expect(flatSketch(spec, view).length).toBeGreaterThan(0);
      expect(buildPatternListing(gradePattern(spec)).tags.length).toBeGreaterThan(0);
    }
  });
  it('the tracksuit chart shows real trouser lengths, not the sweatshirt length', () => {
    const spec = makeSpec({ garment: 'tracksuit', sizeRange: 'adult-xs-3xl' });
    const chart = buildSizeChart(spec);
    const col = (k: string) => chart.columns.findIndex((c) => c.key === k);
    const row = chart.rows[3];
    expect(row.cm[col('outseam')]).toBeGreaterThan(row.cm[col('length')] * 1.2);
    expect(row.cm[col('inseam')]).toBeGreaterThan(40);
  });
  it('the joggers flat marks the trouser seams; a tracksuit flat marks the sweatshirt seams', () => {
    expect(Object.keys(flatSketchMarks(makeSpec({ garment: 'joggers', sizeRange: 'adult-xs-3xl' }), 'front').marks)).toEqual(expect.arrayContaining(['waist', 'side', 'hem', 'inseam', 'crotch']));
    expect(Object.keys(flatSketchMarks(makeSpec({ garment: 'tracksuit', sizeRange: 'adult-xs-3xl' }), 'front').marks)).toEqual(expect.arrayContaining(['neck', 'shoulder', 'armhole', 'sleeveHem']));
  });
});

describe('full kit (real PDFs) for the new garments', () => {
  it.each([
    ['sweatshirt', 'kids-0-11'],
    ['joggers', 'adult-xs-3xl'],
    ['tracksuit', 'men-s-3xl'],
  ] as const)('%s %s builds the A4, plotter and spec PDFs', async (garment, sizeRange) => {
    const kit = await buildPatternKit(makeSpec({ garment, sizeRange, brand: 'Tailor.ge' }));
    expect((await PDFDocument.load(kit.a4Pdf)).getPageCount()).toBe(kit.tiling.pages.length + 1);
    expect((await PDFDocument.load(kit.plotterPdf)).getPageCount()).toBe(1);
    expect((await PDFDocument.load(kit.instructionsEn)).getPageCount()).toBeGreaterThanOrEqual(5);
    expect((await PDFDocument.load(kit.instructionsKa)).getPageCount()).toBeGreaterThanOrEqual(5);
    expect(kit.svg).toContain('<svg');
  }, 120_000);
});
