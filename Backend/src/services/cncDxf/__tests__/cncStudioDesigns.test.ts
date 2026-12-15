// CNC studio text & drawing tabs (designs.ts): letter bridges, cut-out parts, backing plates, keychain ring,
// cake-topper stick, curved text, the Single-Line centre-line font, font fallback, and the drawing board.
import { EmptyDesignError, vectorizeDrawing, vectorizeText } from '..';
import { normalizeParams, type CncParams } from '../types';
import { FONT_IDS } from '../fonts';
import { layoutText } from '../textLayout';
import { bbox } from '../geometry';
import type { CncTextDesign } from '../../../schemas/cncDesignSchemas';

const params = (preset: string): CncParams => { const p = normalizeParams({ preset }); if (!p.ok) throw new Error(p.message); return p.value; };
const text = (over: Partial<CncTextDesign>): CncTextDesign => ({ text: 'OBA', fontId: 'sans-bold', sizeMm: 30, letterSpacing: 0, lineSpacing: 1.2, align: 'center', curve: 0, backingMm: 0, attachment: 'NONE', bridges: true, weld: true, ...over });
const opts = { preview: true };

test('every library font loads and sets Georgian and Latin text', () => {
  for (const fontId of FONT_IDS) {
    const contours = layoutText({ text: 'ნინო Nino', fontId, sizeMm: 20, letterSpacing: 0, lineSpacing: 1.2, align: 'left', curve: 0 });
    expect(contours.length).toBeGreaterThan(4);
  }
});

test('a font without Georgian (Pacifico) borrows the letters from its fallback instead of empty boxes', () => {
  const georgian = layoutText({ text: 'ა', fontId: 'script', sizeMm: 20, letterSpacing: 0, lineSpacing: 1.2, align: 'left', curve: 0 });
  const calligraphic = layoutText({ text: 'ა', fontId: 'calligraphic', sizeMm: 20, letterSpacing: 0, lineSpacing: 1.2, align: 'left', curve: 0 });
  const size = (c: typeof georgian) => { const b = bbox(c.flat()); return [b.maxX - b.minX, b.maxY - b.minY]; };
  // Same letter shape (the baseline follows the main font).
  size(georgian).forEach((v, i) => expect(v).toBeCloseTo(size(calligraphic)[i], 3));
});

test('wood stencil: closed letters get bridges so their middles stay in the sheet', () => {
  const d = vectorizeText(text({ text: 'OBADP' }), params('WOOD_CUT'), opts);
  expect(d.stats.bridges).toBeGreaterThanOrEqual(10); // >= 2 per counter: O, B (2), A, D, P
  expect(d.stats.layers.ENGRAVE.paths).toBe(0);
  expect(d.paths.some((p) => !p.closed)).toBe(true); // bridged rings are open cut pieces
});

test('bridges off: the letters are cut out as parts, counters cut whole', () => {
  const d = vectorizeText(text({ text: 'OBADP', bridges: false }), params('WOOD_CUT'), opts);
  expect(d.stats.bridges).toBe(0);
  expect(d.paths.every((p) => p.closed && p.layer === 'CUT')).toBe(true);
});

test('Auto-Weld joins letters that almost touch into one part', () => {
  // Negative spacing makes the letters overlap a little; welded, "ooo" becomes one outline (+ 3 counters).
  const welded = vectorizeText(text({ text: 'ooo', letterSpacing: -0.08, bridges: false }), params('WOOD_CUT'), opts);
  const outers = welded.paths.filter((p) => p.closed).length;
  expect(outers).toBe(4);
});

test('backing plate: leather engraves the text and cuts one plate outline, 5 mm around it', () => {
  const d = vectorizeText(text({ text: 'გიორგი', fontId: 'rounded', sizeMm: 20, backingMm: 5 }), params('LEATHER_ACRYLIC'), opts);
  expect(d.stats.layers.CUT.paths).toBe(1);
  expect(d.stats.layers.ENGRAVE.paths).toBeGreaterThan(5);
  expect(d.widthMm).toBeGreaterThan(d.artworkWidthMm + 9); // 5 mm each side
  expect(d.widthMm).toBeLessThan(d.artworkWidthMm + 10.6);
});

test('letters far apart still get ONE plate', () => {
  const d = vectorizeText(text({ text: 'A     B', sizeMm: 20, backingMm: 3 }), params('LEATHER_ACRYLIC'), opts);
  expect(d.stats.layers.CUT.paths).toBe(1);
});

test('keychain ring: a cut hole outside the letters, welded to the plate', () => {
  const plain = vectorizeText(text({ text: 'ANA', backingMm: 3 }), params('LEATHER_ACRYLIC'), opts);
  const ring = vectorizeText(text({ text: 'ANA', backingMm: 3, attachment: 'RING_TOP' }), params('LEATHER_ACRYLIC'), opts);
  expect(ring.stats.layers.CUT.paths).toBe(2); // plate + hole
  expect(ring.heightMm).toBeGreaterThan(plain.heightMm + 5);
  const left = vectorizeText(text({ text: 'ANA', backingMm: 3, attachment: 'RING_LEFT' }), params('LEATHER_ACRYLIC'), opts);
  expect(left.widthMm).toBeGreaterThan(plain.widthMm + 3); // the A's slanted side leaves room, so less than a full ring
});

test('cake topper: the stick is welded to the letters and the part is cut out whole (no bridges)', () => {
  const d = vectorizeText(text({ text: 'Love', fontId: 'script', attachment: 'STICK' }), params('WOOD_CUT'), opts);
  expect(d.stats.bridges).toBe(0);
  expect(d.heightMm).toBeGreaterThan(d.artworkHeightMm + 60);
});

test('curved text bends the line onto an arc', () => {
  const straight = vectorizeText(text({ text: 'CURVED TEXT', sizeMm: 10 }), params('WOOD_CUT'), opts);
  const arc = vectorizeText(text({ text: 'CURVED TEXT', sizeMm: 10, curve: 50 }), params('WOOD_CUT'), opts);
  expect(arc.heightMm).toBeGreaterThan(straight.heightMm * 2);
  expect(arc.widthMm).toBeLessThan(straight.widthMm);
});

test('Single-Line font: open centre lines on the ENGRAVE layer, Georgian included', () => {
  const d = vectorizeText(text({ text: 'ანა Ana', fontId: 'single-line', sizeMm: 20 }), params('LEATHER_ACRYLIC'), opts);
  expect(d.stats.layers.CUT.paths).toBe(0);
  expect(d.stats.layers.ENGRAVE.paths).toBeGreaterThan(3);
  expect(d.paths.some((p) => !p.closed)).toBe(true);
  // A centre line is far shorter than the outlines of the same letters.
  const outline = vectorizeText(text({ text: 'ანა Ana', fontId: 'condensed', sizeMm: 20 }), params('LEATHER_ACRYLIC'), opts);
  expect(d.stats.engraveLengthMm).toBeLessThan(outline.stats.engraveLengthMm);
});

test('Asomtavruli turns Mkhedruli into the old capitals', () => {
  const asom = layoutText({ text: 'ა', fontId: 'asomtavruli', sizeMm: 20, letterSpacing: 0, lineSpacing: 1.2, align: 'left', curve: 0 });
  const serif = layoutText({ text: 'Ⴀ', fontId: 'asomtavruli', sizeMm: 20, letterSpacing: 0, lineSpacing: 1.2, align: 'left', curve: 0 });
  expect(bbox(asom.flat())).toEqual(bbox(serif.flat()));
});

test('blank text is refused', () => {
  expect(() => vectorizeText(text({ text: '   ' }), params('WOOD_CUT'), opts)).toThrow(EmptyDesignError);
});

test('drawing board: strokes are scaled to the width, the eraser cuts them, a ring and plate are added', () => {
  const strokes = [{ points: [0, 0, 100, 0, 100, 60, 0, 60, 0, 0], width: 8, erase: false }];
  const d = vectorizeDrawing({ strokes, widthMm: 80, smoothing: 0, backingMm: 0, attachment: 'NONE', bridges: false, weld: true }, params('WOOD_CUT'), opts);
  expect(d.artworkWidthMm).toBeCloseTo(80, 0);
  expect(d.stats.layers.CUT.paths).toBe(2); // the frame's outer and inner edge
  const erased = vectorizeDrawing({ strokes: [...strokes, { points: [50, -10, 50, 10], width: 20, erase: true }], widthMm: 80, smoothing: 0, backingMm: 0, attachment: 'NONE', bridges: false, weld: true }, params('WOOD_CUT'), opts);
  expect(erased.stats.layers.CUT.paths).toBe(1); // the frame is cut open: one outline
  const tag = vectorizeDrawing({ strokes, widthMm: 80, smoothing: 5, backingMm: 3, attachment: 'RING_TOP', bridges: true, weld: true }, params('LEATHER_ACRYLIC'), opts);
  expect(tag.stats.layers.CUT.paths).toBe(2); // plate + ring hole
  expect(() => vectorizeDrawing({ strokes: [{ points: [0, 0, 10, 10], width: 5, erase: true }], widthMm: 80, smoothing: 0, backingMm: 0, attachment: 'NONE', bridges: true, weld: true }, params('WOOD_CUT'), opts)).toThrow(EmptyDesignError);
});
