import {
  barcodeZone, coverDimensions, gutterForPageCount, interiorPageSize, minOuterMargin, normalizePageCount,
  spineTextAllowed, spineWidth, stabilizePageCount, KDP_TRIMS, maxPagesFor,
} from '../kdpSpecs';

describe('kdpSpecs', () => {
  test('page counts are rounded up to even', () => {
    expect(normalizePageCount(101)).toBe(102);
    expect(normalizePageCount(100)).toBe(100);
    expect(() => normalizePageCount(0)).toThrow(RangeError);
  });

  test.each([
    [24, 0.375], [150, 0.375], [151, 0.5], [152, 0.5], [300, 0.5], [301 + 1, 0.625], [500, 0.625], [502, 0.75], [700, 0.75], [702, 0.875], [760, 0.875], [828, 0.875],
  ])('gutter for %i pages = %f in', (pages, gutter) => {
    expect(gutterForPageCount(pages)).toBe(gutter);
  });

  test('gutter rejects out-of-range page counts', () => {
    expect(() => gutterForPageCount(22)).toThrow(/at least 24/);
    expect(() => gutterForPageCount(830)).toThrow(/at most 828/);
  });

  test('interior page size adds bleed on outside/top/bottom only', () => {
    expect(interiorPageSize('6x9', false)).toEqual({ widthIn: 6, heightIn: 9 });
    expect(interiorPageSize('6x9', true)).toEqual({ widthIn: 6.125, heightIn: 9.25 });
    expect(interiorPageSize('8.5x11', true)).toEqual({ widthIn: 8.625, heightIn: 11.25 });
    expect(minOuterMargin(true)).toBe(0.375);
    expect(minOuterMargin(false)).toBe(0.25);
  });

  test('spine width = pages x paper thickness', () => {
    expect(spineWidth(100, 'white')).toBeCloseTo(0.2252, 4);
    expect(spineWidth(100, 'cream')).toBeCloseTo(0.25, 4);
    expect(spineWidth(200, 'premiumColor')).toBeCloseTo(0.4694, 4);
    // odd page counts are padded to even before measuring
    expect(spineWidth(101, 'white')).toBe(spineWidth(102, 'white'));
  });

  test('cover wrap: bleed on all four sides + two trims + spine', () => {
    const c = coverDimensions('6x9', 200, 'white');
    expect(c.spineIn).toBeCloseTo(0.4504, 4);
    expect(c.widthIn).toBeCloseTo(0.25 + 12 + 0.4504, 4);
    expect(c.heightIn).toBeCloseTo(9.25, 4);
    const big = coverDimensions('8.5x11', 300, 'cream');
    expect(big.widthIn).toBeCloseTo(0.25 + 17 + 0.75, 4);
    expect(big.heightIn).toBeCloseTo(11.25, 4);
  });

  test('spine text only from 79 pages', () => {
    expect(spineTextAllowed(78)).toBe(false);
    expect(spineTextAllowed(79)).toBe(true); // 79 -> 80
    expect(spineTextAllowed(80)).toBe(true);
  });

  test('barcode zone is 2 x 1.2 in, bottom-right of the back cover, inside trim', () => {
    const z = barcodeZone('6x9');
    expect(z.widthIn).toBe(2);
    expect(z.heightIn).toBe(1.2);
    // right edge sits one clearance (0.25 in) left of the spine fold = bleed + back trim width
    expect(z.xIn + z.widthIn).toBeCloseTo(0.125 + 6 - 0.25, 4);
    expect(z.yIn).toBeCloseTo(0.375, 4);
    for (const t of Object.keys(KDP_TRIMS) as Array<keyof typeof KDP_TRIMS>) {
      const r = barcodeZone(t);
      expect(r.xIn).toBeGreaterThan(0.125);
      expect(r.xIn + r.widthIn).toBeLessThanOrEqual(0.125 + KDP_TRIMS[t].widthIn);
    }
  });

  test('stabilizePageCount settles when the gutter tier changes the page count', () => {
    // 148 pages at 0.375 in grows to 152 (new tier 0.5 in); at 0.5 in it stays 152 -> stable.
    const calls: number[] = [];
    const result = stabilizePageCount((g) => { calls.push(g); return g === 0.375 ? 152 : 152; }, 148);
    expect(result).toEqual({ pages: 152, insideIn: 0.5, iterations: 2 });
    expect(calls).toEqual([0.375, 0.5]);
  });

  test('stabilizePageCount does not oscillate on a tier boundary (wider gutter is allowed)', () => {
    // 0.375 -> 152 pages; 0.5 -> 150 pages (needs only 0.375). Keeping 0.5 in on 150 pages is valid.
    const result = stabilizePageCount((g) => (g === 0.375 ? 152 : 150), 148);
    expect(result.pages).toBe(150);
    expect(result.insideIn).toBe(0.5);
  });

  test('stabilizePageCount fails loudly if it never settles within maxIterations', () => {
    // every wider gutter pushes the book into the next tier, so no iteration is ever stable
    const grow = (g: number) => (g === 0.375 ? 152 : g === 0.5 ? 302 : g === 0.625 ? 502 : 702);
    expect(() => stabilizePageCount(grow, 100, 2)).toThrow(/did not stabilise/);
  });

  test('cream paper has a lower page limit than white', () => {
    expect(maxPagesFor('cream')).toBe(776);
    expect(maxPagesFor('white')).toBe(828);
  });
});
