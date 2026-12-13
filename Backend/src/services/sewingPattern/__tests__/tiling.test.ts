import { A4, computeTiling } from '../tiling';
import { buildSheetDrawing, primBBox } from '../drawing';
import { gradePattern, makeSpec } from '../spec';
import { renderPlotterPdf, renderTiledA4Pdf } from '../pdf';
import { PDFDocument } from 'pdf-lib';

const full = (w: number, h: number) => [{ minX: 0, minY: 0, maxX: w, maxY: h }];

describe('computeTiling', () => {
  it('uses one page when the sheet fits the printable window', () => {
    const t = computeTiling(150, 200, full(150, 200));
    expect(t.cols).toBe(1);
    expect(t.rows).toBe(1);
    expect(t.pages.map((p) => p.number)).toEqual([1]);
  });

  it('covers the whole sheet: every point lies in at least one window and neighbours overlap', () => {
    const W = 914;
    const H = 1300;
    const t = computeTiling(W, H, full(W, H));
    expect(t.winW).toBe(A4.w - 20);
    expect(t.stepX).toBe(t.winW - t.overlap);
    for (const x of [0, 1, 189.9, 190, 500, W - 0.01]) {
      for (const y of [0, 276.9, 277, 800, H - 0.01]) {
        const hit = t.tiles.some((tile) => x >= tile.x0 && x <= tile.x0 + t.winW && y >= tile.y0 && y <= tile.y0 + t.winH);
        expect(hit).toBe(true);
      }
    }
    expect(t.tiles[0].x0 + t.winW - t.tiles[1].x0).toBe(t.overlap);
    expect(t.cols * t.rows).toBe(t.tiles.length);
  });

  it('skips windows with no drawing and numbers the rest 1..n row by row', () => {
    // content only in the top-left and bottom-right corners of a 3x3 sheet
    const t = computeTiling(520, 760, [
      { minX: 5, minY: 5, maxX: 50, maxY: 50 },
      { minX: 480, minY: 700, maxX: 515, maxY: 755 },
    ]);
    expect(t.pages.map((p) => p.number)).toEqual([1, 2]);
    expect(t.pages[0]).toMatchObject({ col: 0, row: 0 });
    expect(t.tiles.filter((x) => x.number === null).length).toBe(t.tiles.length - 2);
  });
});

describe('PDF output', () => {
  const pattern = gradePattern(makeSpec({ garment: 'tshirt', sizeRange: 'kids-0-11', brand: 'Tailor.ge' }));
  const drawing = buildSheetDrawing(pattern);

  it('plotter PDF is one page at the true sheet size (1:1)', async () => {
    const pdf = await renderPlotterPdf(drawing, 'T-shirt', 'Tailor.ge');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo((drawing.w / 25.4) * 72, 1);
    expect(height).toBeCloseTo((drawing.h / 25.4) * 72, 1);
  });

  it('tiled PDF = assembly map + one A4 page per non-empty tile', async () => {
    const { pdf, tiling } = await renderTiledA4Pdf(drawing, 'T-shirt', 'Tailor.ge');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(tiling.pages.length + 1);
    expect(tiling.pages.length).toBeGreaterThan(3);
    const { width, height } = doc.getPage(1).getSize();
    expect(width).toBeCloseTo((210 / 25.4) * 72, 1);
    expect(height).toBeCloseTo((297 / 25.4) * 72, 1);
    // every drawing primitive lands on at least one numbered page
    for (const prim of drawing.prims) {
      const b = primBBox(prim);
      const hit = tiling.pages.some((t) => b.minX < t.x0 + tiling.winW && b.maxX > t.x0 && b.minY < t.y0 + tiling.winH && b.maxY > t.y0);
      expect(hit).toBe(true);
    }
  }, 60_000);
});
