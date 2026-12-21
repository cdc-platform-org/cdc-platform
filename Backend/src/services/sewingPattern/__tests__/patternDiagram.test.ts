// Front/back flats derived from the pattern itself (diagram/): the typed PatternDiagramSpec, routing by silhouette (no
// generic outline), validation that fails when a required garment feature is missing or was not drawn, imported DXF/SVG
// contours, and golden SVGs. Review a drawing change by opening __golden__/*.svg in a browser; regenerate on purpose with
//   UPDATE_GOLDEN=1 pnpm jest src/services/sewingPattern/__tests__/patternDiagram.test.ts
import * as fs from 'fs';
import * as path from 'path';
import {
  buildGarmentViews,
  deriveDiagramSpec,
  diagramSpecForPattern,
  DiagramValidationError,
  expectedFeatures,
  primsBox,
  torsoRuns,
  validateViews,
  viewsToSvg,
  withImportedContours,
  type DiagramPieceInput,
  type GarmentViews,
  type PatternDiagramSpec,
} from '../diagram';
import { buildPieces } from '../garments';
import { P } from '../geometry';
import { sizesFor } from '../sizes';
import { makeSpec } from '../spec';
import { GARMENT_TYPES, type GarmentType, type SizeRange } from '../types';

const GOLDEN_DIR = path.join(__dirname, '__golden__');

/** Byte-for-byte SVG comparison; a missing golden is written locally but fails on CI. */
function expectGolden(name: string, svg: string): void {
  const file = path.join(GOLDEN_DIR, `${name}.svg`);
  if (process.env.UPDATE_GOLDEN === '1' || (!fs.existsSync(file) && !process.env.CI)) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(file, svg);
  }
  expect(svg).toBe(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
}

function piecesOf(garment: GarmentType, range: SizeRange = 'men-s-3xl'): DiagramPieceInput[] {
  const sizes = sizesFor(range);
  return buildPieces(garment, sizes[Math.floor((sizes.length - 1) / 2)]).map((p) => ({ id: p.id, cut: p.cut, edges: p.edges }));
}

/** The same hoodie cut as a pullover: centre front on the fold instead of a zip seam. */
const asPullover = (pieces: DiagramPieceInput[]) =>
  pieces.map((p) => (p.id !== 'front' ? p : { ...p, cut: { count: 1, onFold: true }, edges: p.edges!.map((e) => (e.pts.every((q) => Math.abs(q.x) < 0.5) ? { ...e, kind: 'fold' as const } : e)) }));
const without = (pieces: DiagramPieceInput[], ...ids: string[]) => pieces.filter((p) => !ids.includes(p.id));

const views = (spec: PatternDiagramSpec): GarmentViews => buildGarmentViews(spec, { strict: true });
const hoodie = (pieces = piecesOf('hoodie')) => deriveDiagramSpec({ garment: 'hoodie', pieces });

describe('PatternDiagramSpec derivation', () => {
  it('unisex zip hoodie: zip from the open front + STEP_ORDER, split kangaroo, 2-panel hood, long sleeves, rib cuffs and hem band', () => {
    const s = diagramSpecForPattern(makeSpec({ garment: 'hoodie', sizeRange: 'men-s-3xl' }));
    expect(s).toMatchObject({ garmentType: 'hoodie', silhouette: 'top', openFront: true, closure: 'zip', collar: null, neckFinish: 'none' });
    expect(s.hood).toMatchObject({ panels: 2 });
    expect(s.hood!.heightMm).toBeGreaterThan(300);
    expect(s.sleeves).toMatchObject({ kind: 'long', cuff: 'rib' });
    expect(s.hemband!.depthMm).toBeCloseTo(60, 5); // 2 x 6 cm rib, folded
    expect(s.pockets).toEqual([expect.objectContaining({ kind: 'split-kangaroo', placement: 'front', count: 2, pieceId: 'pocket' })]);
    expect(s.contours.front!.runs?.neck).toBeDefined();
    expect(s.unmappedPieces).toEqual([]);
  });

  it('is unisex: the women and men ranges give the same features (only the measurements differ)', () => {
    const men = views(diagramSpecForPattern(makeSpec({ garment: 'hoodie', sizeRange: 'men-s-3xl' })));
    const women = views(diagramSpecForPattern(makeSpec({ garment: 'hoodie', sizeRange: 'adult-xs-3xl' })));
    expect(women.front.features).toEqual(men.front.features);
    expect(women.back.features).toEqual(men.back.features);
    expect(primsBox(women.front.prims).w).not.toBeCloseTo(primsBox(men.front.prims).w, 0);
  });

  it('pullover and pocket variants come from the pieces, not from the garment label', () => {
    const pullover = hoodie(asPullover(piecesOf('hoodie')));
    expect(pullover.closure).toBe('none');
    expect(pullover.pockets.map((p) => p.kind)).toEqual(['kangaroo']);
    expect(hoodie(without(piecesOf('hoodie'), 'pocket')).pockets).toEqual([]);
    expect(hoodie(without(asPullover(piecesOf('hoodie')), 'pocket'))).toMatchObject({ closure: 'none', pockets: [] });
  });

  it('non-hoodie garments: sweatshirt, shirt, jacket, trousers, tracksuit', () => {
    const sweat = diagramSpecForPattern(makeSpec({ garment: 'sweatshirt', sizeRange: 'men-s-3xl' }));
    expect(sweat).toMatchObject({ hood: null, closure: 'none', neckFinish: 'rib-band', sleeves: { kind: 'long', cuff: 'rib' } });
    const shirt = diagramSpecForPattern(makeSpec({ garment: 'shirt', sizeRange: 'men-s-3xl' }));
    expect(shirt).toMatchObject({ closure: 'buttons', collar: { kind: 'shirt' }, sleeves: { cuff: 'shirt' } });
    expect(shirt.buttons!.count).toBeGreaterThanOrEqual(6);
    expect(shirt.pockets.map((p) => p.kind)).toEqual(['breast']);
    expect(diagramSpecForPattern(makeSpec({ garment: 'jacket', sizeRange: 'men-s-3xl' }))).toMatchObject({ closure: 'zip', collar: { kind: 'stand' }, hood: null });
    expect(diagramSpecForPattern(makeSpec({ garment: 'vest', sizeRange: 'men-s-3xl' }))).toMatchObject({ closure: 'buttons', neckFinish: 'facing', sleeves: { kind: 'none' } });
    const trousers = diagramSpecForPattern(makeSpec({ garment: 'trousers', sizeRange: 'men-s-3xl' }));
    expect(trousers).toMatchObject({ silhouette: 'bottoms', waist: { kind: 'waistband', elastic: true, drawstring: false }, ankleCuffs: null });
    expect(trousers.pockets).toEqual([expect.objectContaining({ kind: 'in-seam', count: 2 })]);
    const set = diagramSpecForPattern(makeSpec({ garment: 'tracksuit', sizeRange: 'men-s-3xl' }));
    expect(set.silhouette).toBe('set');
    expect(set.parts.map((p) => [p.garmentType, p.silhouette])).toEqual([['sweatshirt', 'top'], ['joggers', 'bottoms']]);
  });
});

describe('front/back routing and features', () => {
  it('zip hoodie: zip, hood opening and split pocket on the front only; hood back seam on the back', () => {
    const v = views(hoodie());
    expect(v.front.features).toEqual(expect.arrayContaining(['body', 'sleeves', 'cuffs:rib', 'hemband', 'hood', 'hood-opening', 'zip', 'pocket:split-kangaroo']));
    expect(v.back.features).toEqual(expect.arrayContaining(['body', 'sleeves', 'cuffs:rib', 'hemband', 'hood', 'hood-seam']));
    for (const t of ['zip', 'hood-opening', 'pocket:split-kangaroo']) expect(v.back.features).not.toContain(t);
    expect(v.issues).toEqual([]);
  });

  it('hood sits on the real neckline of each view: deeper at the front than at the back', () => {
    const s = hoodie();
    const frontNeck = torsoRuns(s.contours.front!)!.neck[0].y;
    const backNeck = torsoRuns(s.contours.back!)!.neck[0].y;
    expect(frontNeck).toBeGreaterThan(backNeck * 2);
    const v = views(s);
    expect(v.front.marks.centre[0][0].y).toBeCloseTo(frontNeck, 6); // the zip starts at the front neck
    expect(primsBox(v.front.prims).minY).toBeLessThan(-200); // the hood rises above the shoulders
  });

  it('pullover hoodie: one kangaroo pocket, no zip', () => {
    const v = views(hoodie(asPullover(piecesOf('hoodie'))));
    expect(v.front.features).toContain('pocket:kangaroo');
    expect(v.front.features).not.toContain('zip');
    expect(v.front.features).not.toContain('pocket:split-kangaroo');
  });

  it('sweatshirt has no hood anywhere; trousers carry no top features; hat and tote are drawn as garments, not one raw piece', () => {
    const sweat = views(diagramSpecForPattern(makeSpec({ garment: 'sweatshirt', sizeRange: 'women' })));
    for (const side of [sweat.front, sweat.back]) expect(side.features.filter((f) => f.startsWith('hood'))).toEqual([]);
    expect(sweat.front.features).toEqual(expect.arrayContaining(['neck:rib-band', 'cuffs:rib', 'hemband']));
    const trousers = views(diagramSpecForPattern(makeSpec({ garment: 'trousers', sizeRange: 'women' })));
    expect(trousers.front.features).toEqual(['body', 'elastic', 'hem-stitch', 'pocket:in-seam', 'waistband']);
    expect(trousers.back.features).toEqual(['body', 'elastic', 'hem-stitch', 'waistband']);
    expect(views(diagramSpecForPattern(makeSpec({ garment: 'hat', sizeRange: 'women' }))).front.features).toEqual(expect.arrayContaining(['body', 'crown', 'brim']));
    expect(views(diagramSpecForPattern(makeSpec({ garment: 'tote', sizeRange: 'women' }))).front.features).toEqual(expect.arrayContaining(['handles', 'pocket:inner']));
  });

  it('a tracksuit is drawn as one outfit: the sweatshirt above the joggers', () => {
    const v = views(diagramSpecForPattern(makeSpec({ garment: 'tracksuit', sizeRange: 'men-s-3xl' })));
    expect(v.front.features).toEqual(expect.arrayContaining(['top/neck:rib-band', 'top/hemband', 'bottoms/waistband', 'bottoms/drawstring', 'bottoms/ankle-cuffs']));
    expect(v.back.features).not.toContain('bottoms/drawstring');
    const topHem = Math.max(...v.front.marks.hem.flat().map((p) => p.y));
    const waist = Math.min(...v.front.marks['bottoms.waist'].flat().map((p) => p.y));
    expect(waist).toBeGreaterThan(topHem);
  });

  it.each(GARMENT_TYPES)('%s: routes to its catalogue silhouette and draws every declared feature (kids, women, men)', (garment) => {
    for (const sizeRange of ['kids-0-11', 'adult-xs-3xl', 'men-s-3xl']) {
      const spec = diagramSpecForPattern(makeSpec({ garment, sizeRange }));
      const v = views(spec); // strict: throws on any validation error
      for (const side of ['front', 'back'] as const) {
        expect(v[side].features).toEqual(expect.arrayContaining(expectedFeatures(spec, side)));
        expect(primsBox(v[side].prims).w).toBeGreaterThan(50);
      }
    }
  });
});

describe('validation (fails in dev/tests, logs in production)', () => {
  const codes = (fn: () => unknown): string[] => {
    try {
      fn();
    } catch (e) {
      if (e instanceof DiagramValidationError) return e.issues.map((i) => i.code);
      throw e;
    }
    return [];
  };

  it('a hoodie without its hood or rib cuffs is rejected', () => {
    expect(codes(() => views(hoodie(without(piecesOf('hoodie'), 'hood'))))).toContain('missing:hood');
    expect(codes(() => views(hoodie(without(piecesOf('hoodie'), 'cuff'))))).toContain('missing:cuffs:rib');
  });

  it('a hoodie without a back piece gets no stand-in silhouette: the empty back view is reported', () => {
    const c = codes(() => views(hoodie(without(piecesOf('hoodie'), 'back'))));
    expect(c).toEqual(expect.arrayContaining(['missing:contour:torso', 'feature-missing']));
  });

  it('a sweatshirt that gained a hood, and a piece with no diagram rule, are rejected', () => {
    const hood = piecesOf('hoodie').find((p) => p.id === 'hood')!;
    expect(codes(() => views(deriveDiagramSpec({ garment: 'sweatshirt', pieces: [...piecesOf('sweatshirt'), hood] })))).toContain('missing:no-hood');
    const stray = { id: 'mystery-flap', cut: { count: 1, onFold: false }, edges: piecesOf('sweatshirt')[0].edges };
    expect(codes(() => views(deriveDiagramSpec({ garment: 'sweatshirt', pieces: [...piecesOf('sweatshirt'), stray] })))).toContain('unmapped-piece');
  });

  it('flags a front-only feature drawn on the back', () => {
    const s = hoodie();
    const v = views(s);
    const issues = validateViews(s, { front: v.front, back: { ...v.back, features: [...v.back.features, 'zip'].sort() } });
    expect(issues).toEqual([expect.objectContaining({ code: 'feature-unexpected', view: 'back' })]);
  });

  it('strict by default outside production; production logs and still returns the views', () => {
    const broken = hoodie(without(piecesOf('hoodie'), 'hood'));
    expect(() => buildGarmentViews(broken)).toThrow(DiagramValidationError);
    const env = process.env.NODE_ENV;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      process.env.NODE_ENV = 'production';
      const v = buildGarmentViews(broken);
      expect(v.front.prims.length).toBeGreaterThan(0);
      expect(v.issues.map((i) => i.code)).toContain('missing:hood');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('missing:hood'));
    } finally {
      process.env.NODE_ENV = env;
      warn.mockRestore();
    }
  });
});

describe('imported DXF / SVG contours', () => {
  it('an outline without edge data (any origin, either winding) finds the same landmarks and draws the same features', () => {
    const s = hoodie();
    // Moved to another origin, counter-clockwise, starting at an arbitrary vertex — as a DXF polyline may come.
    const dxf = (pts: { x: number; y: number }[]) => ({ pts: [...pts.slice(7), ...pts.slice(0, 7)].map((p) => P(p.x + 500, p.y + 300)).reverse(), source: 'dxf' as const });
    const imported = withImportedContours(s, { front: dxf(s.contours.front!.pts), back: dxf(s.contours.back!.pts) });
    expect(imported.contours.front!.runs).toBeUndefined();
    const a = torsoRuns(s.contours.front!)!;
    const b = torsoRuns(imported.contours.front!)!;
    expect(b.armhole[0].x).toBeCloseTo(a.armhole[0].x, 6); // shoulder tip
    expect(b.side[0].y).toBeCloseTo(a.side[0].y, 6); // underarm
    expect(views(imported).front.features).toEqual(views(s).front.features);
  });

  it('the views follow the imported shape (a 10 % wider front gives a wider front view)', () => {
    const s = hoodie();
    const wide = withImportedContours(s, { front: { pts: s.contours.front!.pts.map((p) => P(p.x * 1.1, p.y)), source: 'svg' } });
    const body = (sp: PatternDiagramSpec) => primsBox(views(sp).front.prims.slice(0, 1)).w;
    expect(body(wide) / body(s)).toBeCloseTo(1.1, 2);
  });

  it('imported trouser legs are hung from the centre line too', () => {
    const s = diagramSpecForPattern(makeSpec({ garment: 'joggers', sizeRange: 'men-s-3xl' }));
    const imported = withImportedContours(s, { legFront: { pts: s.contours.legFront!.pts, source: 'dxf' }, legBack: { pts: s.contours.legBack!.pts, source: 'dxf' } });
    expect(views(imported).front.features).toEqual(views(s).front.features);
    expect(primsBox(views(imported).front.prims).w).toBeCloseTo(primsBox(views(s).front.prims).w, 3);
  });
});

describe('golden SVGs (deterministic vector output)', () => {
  const cases: [string, () => PatternDiagramSpec][] = [
    ['hoodie-unisex-zip', () => diagramSpecForPattern(makeSpec({ garment: 'hoodie', sizeRange: 'men-s-3xl' }))],
    ['hoodie-pullover-kangaroo', () => hoodie(asPullover(piecesOf('hoodie')))],
    ['hoodie-zip-no-pocket', () => hoodie(without(piecesOf('hoodie'), 'pocket'))],
    ['sweatshirt', () => diagramSpecForPattern(makeSpec({ garment: 'sweatshirt', sizeRange: 'men-s-3xl' }))],
    ['shirt', () => diagramSpecForPattern(makeSpec({ garment: 'shirt', sizeRange: 'men-s-3xl' }))],
    ['joggers', () => diagramSpecForPattern(makeSpec({ garment: 'joggers', sizeRange: 'adult-xs-3xl' }))],
    ['tracksuit', () => diagramSpecForPattern(makeSpec({ garment: 'tracksuit', sizeRange: 'men-s-3xl' }))],
  ];
  it.each(cases)('%s', (name, make) => {
    const svg = viewsToSvg(views(make()));
    expect(viewsToSvg(views(make()))).toBe(svg); // same input, same bytes
    expectGolden(name, svg);
  });
});
