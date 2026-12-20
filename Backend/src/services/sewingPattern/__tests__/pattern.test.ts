import { bbox, offsetPolygon, polygonArea, P } from '../geometry';
import { SIZE_TABLES, parseSizeRange } from '../sizes';
import { gradePattern, makeSpec } from '../spec';
import { GARMENT_TYPES } from '../types';
import { buildSheetDrawing, drawingToSvg, SIZE_STYLES, styleForSize, layoutSheet } from '../drawing';
import { flatSketch, primsBox } from '../flatSketch';

describe('size tables', () => {
  it('has the 15 Tailor.ge kids sizes (0/3m … 10/11y), women XS–3XL and men S–3XL, each larger than the one before', () => {
    expect(SIZE_TABLES['kids-0-11'].map((s) => s.label)).toEqual(['0/3m', '3/6m', '6/9m', '9/12m', '12/18m', '18/24m', '2y', '3y', '4y', '5y', '6/7y', '7/8y', '8/9y', '9/10y', '10/11y']);
    expect(SIZE_TABLES['men-s-3xl'].map((s) => s.label)).toEqual(['S', 'M', 'L', 'XL', '2XL', '3XL']);
    expect(SIZE_TABLES['adult-xs-3xl'].map((s) => s.label)).toEqual(['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL']);
    for (const table of Object.values(SIZE_TABLES)) {
      for (let i = 1; i < table.length; i++) {
        for (const key of ['height', 'chest', 'waist', 'hip', 'shoulder', 'neck', 'armLength', 'backLength'] as const) {
          expect(table[i].m[key]).toBeGreaterThan(table[i - 1].m[key]);
        }
      }
    }
  });

  it('understands the ranges the admin types', () => {
    expect(parseSizeRange('0–11 years')).toBe('kids-0-11');
    expect(parseSizeRange('XS–3XL')).toBe('adult-xs-3xl');
    expect(parseSizeRange('Women')).toBe('adult-xs-3xl');
    expect(parseSizeRange('men-s-3xl')).toBe('men-s-3xl');
    expect(parseSizeRange('Men (S–3XL)')).toBe('men-s-3xl');
    expect(parseSizeRange('')).toBeUndefined();
  });
});

describe('offsetPolygon (seam allowance)', () => {
  const square = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];
  it('grows every edge by its own allowance and leaves a fold edge (0) untouched', () => {
    // segment order: top, right, bottom, left(fold)
    const out = offsetPolygon(square, [10, 10, 20, 0]);
    const b = bbox(out);
    expect(b.minX).toBeCloseTo(0, 6);
    expect(b.minY).toBeCloseTo(-10, 6);
    expect(b.maxX).toBeCloseTo(110, 6);
    expect(b.maxY).toBeCloseTo(120, 6);
  });
  it('works for a counter-clockwise polygon too', () => {
    const out = offsetPolygon([...square].reverse(), [10, 10, 10, 10]);
    expect(Math.abs(polygonArea(out))).toBeCloseTo(120 * 120, 3);
  });
});

describe.each(GARMENT_TYPES)('graded %s pattern', (garment) => {
  const range = garment === 'hoodie' || garment === 'dress' ? 'adult-xs-3xl' : 'kids-0-11';
  const pattern = gradePattern(makeSpec({ garment, sizeRange: range, brand: 'Tailor.ge' }));

  it('has every piece in every size, cutting line outside the sewing line except on a fold', () => {
    expect(pattern.pieces.length).toBeGreaterThanOrEqual(2);
    for (const piece of pattern.pieces) {
      for (const size of pattern.spec.sizes) {
        const stitch = piece.stitch[size];
        const cutLine = piece.cutLine[size];
        expect(stitch.length).toBeGreaterThan(3);
        expect(cutLine).toHaveLength(stitch.length);
        const hasAllowance = Math.abs(polygonArea(cutLine)) >= Math.abs(polygonArea(stitch));
        expect(hasAllowance).toBe(true);
        for (const p of cutLine) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      }
    }
  });

  it('grows with the size (largest cutting outline is bigger than the smallest)', () => {
    const sizes = pattern.spec.sizes;
    const body = pattern.pieces[0];
    const small = Math.abs(polygonArea(body.cutLine[sizes[0]]));
    const large = Math.abs(polygonArea(body.cutLine[sizes[sizes.length - 1]]));
    expect(large).toBeGreaterThan(small * 1.2);
  });

  it('keeps the grainline inside the piece bounding box', () => {
    for (const piece of pattern.pieces) {
      const b = bbox(Object.values(piece.cutLine).flat());
      for (const p of [piece.grain.a, piece.grain.b]) {
        expect(p.x).toBeGreaterThan(b.minX);
        expect(p.x).toBeLessThan(b.maxX);
        expect(p.y).toBeGreaterThan(b.minY);
        expect(p.y).toBeLessThan(b.maxY);
      }
    }
  });
});

describe('fold pieces', () => {
  it('a t-shirt front/back are cut on a fold and expose their fold line; the fold edge gets no allowance', () => {
    const pattern = gradePattern(makeSpec({ garment: 'tshirt', sizeRange: 'kids-0-11' }));
    const front = pattern.pieces.find((p) => p.id === 'front')!;
    expect(front.cut).toMatchObject({ count: 1, onFold: true });
    expect(front.fold).toBeDefined();
    const s = '4y';
    expect(Math.min(...front.cutLine[s].map((p) => p.x))).toBeCloseTo(0, 5); // centre-front stays at x = 0
  });
  it('a zip hoodie front is a mirrored pair with an open centre front', () => {
    const pattern = gradePattern(makeSpec({ garment: 'hoodie', sizeRange: 'adult-xs-3xl' }));
    const front = pattern.pieces.find((p) => p.id === 'front')!;
    expect(front.cut).toMatchObject({ count: 2, onFold: false, mirror: true });
    expect(front.fold).toBeUndefined();
  });
});

describe('pattern sheet', () => {
  const pattern = gradePattern(makeSpec({ garment: 'tshirt', sizeRange: 'kids-0-11', brand: 'Tailor.ge' }));
  const drawing = buildSheetDrawing(pattern);
  const svg = drawingToSvg(drawing);

  it('gives adjacent sizes different colours and all four stroke patterns', () => {
    expect(new Set(SIZE_STYLES)).toEqual(new Set(['solid', 'dashed', 'dotted', 'dash-dot']));
    for (let i = 1; i < 15; i++) {
      const a = styleForSize(i - 1);
      const b = styleForSize(i);
      expect(a.stroke).not.toBe(b.stroke);
      expect(a.pattern).not.toBe(b.pattern);
    }
  });

  it('prints the legend, grainline, fold line, cut counts and the brand — in English and Georgian', () => {
    expect(svg).toContain('SIZE LEGEND');
    expect(svg).toContain('3/6m · dashed');
    expect(svg).toContain('GRAINLINE');
    expect(svg).toContain('ძაფის მიმართულება');
    expect(svg).toContain('ნაჭრის ნაკეცის ხაზი');
    expect(svg).toContain('CUT 1 ON FOLD');
    expect(svg).toContain('გამოჭერით 2 ცალი');
    expect(svg).toContain('Tailor.ge');
    expect(svg).toContain('stroke-dasharray');
  });

  it('places no two pieces on top of each other and keeps everything on the sheet', () => {
    const layout = layoutSheet(pattern);
    const boxes = layout.placements.map((pl) => {
      const piece = pattern.pieces.find((p) => p.id === pl.id)!;
      const b = bbox(Object.values(piece.cutLine).flat());
      return { minX: b.minX + pl.dx, minY: b.minY + pl.dy, maxX: b.maxX + pl.dx, maxY: b.maxY + pl.dy };
    });
    boxes.forEach((a, i) => {
      expect(a.minX).toBeGreaterThanOrEqual(0);
      expect(a.maxX).toBeLessThanOrEqual(layout.width);
      expect(a.maxY).toBeLessThanOrEqual(layout.height);
      boxes.slice(i + 1).forEach((b) => {
        const overlap = a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
        expect(overlap).toBe(false);
      });
    });
  });

  it('draws a 100 mm scale-check square', () => {
    const square = drawing.prims.find((p) => p.t === 'rect' && p.w === 100 && p.h === 100);
    expect(square).toBeDefined();
  });
});

describe.each(GARMENT_TYPES)('flat sketch and parts of %s', (garment) => {
  it('draws a non-empty technical flat for both views and has bilingual piece names', () => {
    const pattern = gradePattern(makeSpec({ garment, sizeRange: 'adult-xs-3xl' }));
    for (const view of ['front', 'back'] as const) {
      const box = primsBox(flatSketch(pattern.spec, view));
      expect(box.w).toBeGreaterThan(50);
      expect(box.h).toBeGreaterThan(50);
    }
    for (const piece of pattern.pieces) {
      expect(piece.nameEn.length).toBeGreaterThan(2);
      expect(piece.nameKa.length).toBeGreaterThan(2);
    }
  });
});
