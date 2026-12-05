// CNC studio guard rails (designs.ts) and the curve pass (geometry.ts curveClosed): a ring / stick always ends up
// cut (engrave presets and separate letters get a slim plate), an empty file is refused (so it is not charged),
// a plate that cannot hold distant parts together is refused, piled-up fat strokes are refused before painting,
// and simplified outlines come back as smooth curves while sharp corners stay sharp.
import { EmptyDesignError, InvalidImageError, vectorizeDrawing, vectorizeText } from '..';
import { DrawingTooComplexError } from '../layout';
import { curveClosed } from '../geometry';
import { normalizeParams, type CncParams } from '../types';
import type { Pt } from '../types';
import type { CncTextDesign } from '../../../schemas/cncDesignSchemas';

const params = (preset: string): CncParams => { const p = normalizeParams({ preset }); if (!p.ok) throw new Error(p.message); return p.value; };
const text = (over: Partial<CncTextDesign>): CncTextDesign => ({ text: 'NINO', fontId: 'sans-bold', sizeMm: 25, letterSpacing: 0, lineSpacing: 1.2, align: 'center', curve: 0, backingMm: 0, attachment: 'NONE', bridges: true, weld: true, ...over });
const opts = { preview: true };

test('engrave preset, keychain ring, no plate: a plate and the ring hole are still CUT', () => {
  const d = vectorizeText(text({ attachment: 'RING_TOP' }), params('LEATHER_ACRYLIC'), opts);
  expect(d.stats.layers.CUT.paths).toBe(2); // plate outline + ring hole
  expect(d.stats.layers.ENGRAVE.paths).toBeGreaterThan(0);
});

test('stencil, cake-topper stick on separate letters: a plate holds them, so nothing falls off', () => {
  const d = vectorizeText(text({ text: 'L  E', attachment: 'STICK' }), params('WOOD_CUT'), opts);
  // One outer cut outline contains everything: the forced plate.
  const closedCut = d.paths.filter((p) => p.layer === 'CUT' && p.closed);
  expect(closedCut.length).toBeGreaterThan(0);
  const xs = d.paths.flatMap((p) => p.points.map(([x]) => x));
  const outer = closedCut.map((p) => { const px = p.points.map(([x]) => x); return Math.max(...px) - Math.min(...px); });
  expect(Math.max(...outer)).toBeCloseTo(Math.max(...xs) - Math.min(...xs), 0);
});

test('stencil, stick on one joined word: welded into the letters, no plate added', () => {
  const d = vectorizeText(text({ text: 'O', attachment: 'STICK' }), params('WOOD_CUT'), opts);
  expect(d.stats.bridges).toBe(0);
  expect(d.paths.filter((p) => p.layer === 'CUT' && p.closed).length).toBe(2); // the O+stick outline and its counter
});

test('a design whose every shape is below the machine minimum is refused, not sold as an empty file', () => {
  expect(() => vectorizeText(text({ text: '-', sizeMm: 8 }), params('METAL_PLASMA'), opts)).toThrow(EmptyDesignError);
});

test('parts too far apart for one plate are refused instead of losing a plate outline', () => {
  expect(() => vectorizeText(text({ text: `I${' '.repeat(40)}I`, sizeMm: 40, backingMm: 3 }), params('LEATHER_ACRYLIC'), opts)).toThrow(InvalidImageError);
});

test('piled-up fat strokes are refused before painting (server stays responsive)', () => {
  const blob = { points: Array.from({ length: 3998 }, (_, i) => (i % 4 < 2 ? 0 : 1000)), width: 200, erase: false };
  const started = Date.now();
  expect(() => vectorizeDrawing({ strokes: Array.from({ length: 60 }, () => blob), widthMm: 600, smoothing: 10, backingMm: 0, attachment: 'NONE', bridges: true, weld: true }, params('WOOD_CUT'), opts)).toThrow(DrawingTooComplexError);
  expect(Date.now() - started).toBeLessThan(3000);
});

test('curveClosed: a coarse polygon of a circle becomes smooth, a square keeps its corners', () => {
  const octagon: Pt[] = Array.from({ length: 8 }, (_, i) => [50 * Math.cos((i * Math.PI) / 4), 50 * Math.sin((i * Math.PI) / 4)]);
  const smooth = curveClosed(octagon, 0.01);
  expect(smooth.length).toBeGreaterThan(64);
  // Every node now lies close to the circle (an octagon's edge middles are 3.8 mm inside it).
  for (const [x, y] of smooth) expect(Math.abs(Math.hypot(x, y) - 50)).toBeLessThan(1.2);
  const square: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  expect(curveClosed(square, 0.01)).toEqual(square);
});
