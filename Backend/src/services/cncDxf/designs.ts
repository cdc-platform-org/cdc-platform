/**
 * CNC studio: typed text ("Text & signs") and freehand drawings ("Drawing & AI sketch") -> VectorDrawing, through
 * the same CAM engine as photos (trace.ts tracing, layout.ts CUT / ENGRAVE layers, bridges, outer contour).
 * Exports: EmptyDesignError, vectorizeText, vectorizeDrawing.
 *
 * The design is drawn into a fine pixel mask (~0.05 mm per pixel, raster.ts): overlapping letters and strokes are
 * united there, Auto-Weld closes the hairline gaps of script lettering, and the mask is traced like a photo.
 * Finishing, the same for both tabs:
 *  backingMm   a backing plate (the outline grown by 3 / 5 / 8 mm) cut out around the design;
 *  attachment  a keychain ring (top or left, its hole cut) or a cake-topper stick, welded to the plate or,
 *              without a plate, to the letters themselves (then the part is cut out whole: no bridges);
 *  bridges     STENCIL presets (wood, metal): bridges hold the middles of closed letters (o, a, B ...) in place;
 *              off = the letters are cut out as parts.
 * The Single-Line font is engraved as centre lines (skeleton.ts). Everything works in mm with y down, then pixels.
 */
import { DrawingTooComplexError, buildDrawing, type DrawingExtras } from './layout';
import { presetProfile } from './presets';
import { centerlines } from './skeleton';
import { closeMask, dilateRound, fillPolygons, newMask, paintCapsules } from './raster';
import { cleanMask, fillHoles, groupLoops, padMask, traceLoops, type Loop, type Mask } from './trace';
import { layoutText } from './textLayout';
import { FONT_LIBRARY } from './fonts';
import { bbox } from './geometry';
import { InvalidImageError } from './errors';
import { LIMITS, type CncParams, type Pt, type VectorDrawing } from './types';
import type { CncDrawDesign, CncTextDesign } from '../../schemas/cncDesignSchemas';

export class EmptyDesignError extends Error {
  constructor(message = 'There is nothing to cut yet.') {
    super(message);
    this.name = 'EmptyDesignError';
  }
}

type Finishing = Pick<CncTextDesign, 'backingMm' | 'attachment' | 'bridges' | 'weld'>;
interface Box { minX: number; minY: number; maxX: number; maxY: number }

/** Keychain ring: a 4-8 mm hole (fits a split ring) with a 2.5 mm wall. */
function ringSize(content: Box) {
  const hole = Math.min(8, Math.max(4, 0.06 * Math.max(content.maxX - content.minX, content.maxY - content.minY)));
  return { holeR: hole / 2, outerR: hole / 2 + 2.5 };
}

/** Cake-topper stick: 4-9 mm wide, 70-130 mm long, with a pointed end. */
function stickSize(content: Box) {
  const w = content.maxX - content.minX; const h = content.maxY - content.minY;
  return { width: Math.min(9, Math.max(4, 0.06 * w)), length: Math.min(130, Math.max(70, 1.6 * h)) };
}

function circle(cx: number, cy: number, r: number, n = 72): Pt[] {
  return Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)] as Pt);
}

interface Canvas { mmPerPx: number; x0: number; y0: number; width: number; height: number }

/** The plate added when an attachment needs one (see finish). */
const FORCED_PLATE_MM = 3;

/** Pixel canvas around the content with room for the plate, ring and stick. */
function makeCanvas(content: Box, f: Finishing, preview: boolean): Canvas {
  const ring = f.attachment === 'RING_TOP' || f.attachment === 'RING_LEFT' ? ringSize(content) : null;
  const stick = f.attachment === 'STICK' ? stickSize(content) : null;
  // Room for a plate even when none is asked for: finish() adds one when a ring / stick would not hold on otherwise.
  const margin = Math.max(f.backingMm, f.attachment === 'NONE' ? 0 : FORCED_PLATE_MM) + 2;
  const left = margin + (f.attachment === 'RING_LEFT' && ring ? ring.outerR * 2 + 1 : 0);
  const top = margin + (f.attachment === 'RING_TOP' && ring ? ring.outerR * 2 + 1 : 0);
  const bottom = margin + (stick ? stick.length + 1 : 0);
  const x0 = content.minX - left; const y0 = content.minY - top;
  const wMm = content.maxX + margin - x0; const hMm = content.maxY + bottom - y0;
  if (wMm > LIMITS.widthMm.max + 40 || hMm > LIMITS.heightMmMax) throw new InvalidImageError(`The design would be ${Math.round(wMm)} x ${Math.round(hMm)} mm; make it smaller (up to ${LIMITS.widthMm.max} mm wide).`);
  // ~0.05 mm per pixel for files (0.1 mm for live previews), coarser only when the canvas would get huge.
  const maxPixels = preview ? 1_200_000 : 5_000_000;
  const mmPerPx = Math.max(preview ? 0.1 : 0.05, Math.sqrt((wMm * hMm) / maxPixels));
  return { mmPerPx, x0, y0, width: Math.ceil(wMm / mmPerPx), height: Math.ceil(hMm / mmPerPx) };
}

const toPx = (c: Canvas) => ([x, y]: Pt): Pt => [(x - c.x0) / c.mmPerPx, (y - c.y0) / c.mmPerPx];

/** The ink pixel nearest the middle of the top edge / the left edge / the bottom edge (where an attachment goes). */
function probe(mask: Mask, side: 'top' | 'left' | 'bottom'): Pt | null {
  const { width: w, height: h, data } = mask;
  let minX = w; let maxX = -1; let minY = h; let maxY = -1;
  for (let i = 0; i < data.length; i += 1) if (data[i]) { const x = i % w; const y = (i - x) / w; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (maxX < 0) return null;
  if (side === 'left') {
    // Leftmost ink in the middle half of the height (else anywhere).
    const band = [minY + (maxY - minY) * 0.25, minY + (maxY - minY) * 0.75];
    for (const [a, b] of [band, [minY, maxY]]) for (let x = minX; x <= maxX; x += 1) for (let y = Math.floor(a); y <= Math.ceil(b); y += 1) if (data[y * w + x]) return [x + 0.5, y + 0.5];
    return null;
  }
  // Topmost (bottommost) ink in the middle 40% of the width (else anywhere).
  const band = [minX + (maxX - minX) * 0.3, minX + (maxX - minX) * 0.7];
  for (const [a, b] of [band, [minX, maxX]]) {
    let best: Pt | null = null;
    for (let x = Math.floor(a); x <= Math.ceil(b); x += 1) {
      if (side === 'top') { for (let y = minY; y <= maxY; y += 1) if (data[y * w + x]) { if (!best || y < best[1]) best = [x + 0.5, y + 0.5]; break; } }
      else { for (let y = maxY; y >= minY; y -= 1) if (data[y * w + x]) { if (!best || y > best[1]) best = [x + 0.5, y + 0.5]; break; } }
    }
    if (best) return best;
  }
  return null;
}

/** Ring (disc + hole) and stick shapes in pixels, placed against the ink (and outside the plate, if any). */
function attachmentShapes(ink: Mask, c: Canvas, content: Box, f: Finishing): { solid: Pt[][]; hole: Pt[] | null } {
  if (f.attachment === 'NONE') return { solid: [], hole: null };
  const s = 1 / c.mmPerPx;
  if (f.attachment === 'STICK') {
    const p = probe(ink, 'bottom');
    if (!p) return { solid: [], hole: null };
    const { width, length } = stickSize(content);
    const hw = (width / 2) * s;
    // Reaches up into the letters (welds), down past the plate, ending in a point that goes into the cake.
    const topY = p[1] - Math.min(0.35 * (content.maxY - content.minY), 12) * s;
    const endY = p[1] + (f.backingMm + length) * s;
    const tip = Math.min(12, length / 4) * s;
    return { solid: [[[p[0] - hw, topY], [p[0] + hw, topY], [p[0] + hw, endY - tip], [p[0], endY], [p[0] - hw, endY - tip]]], hole: null };
  }
  const side = f.attachment === 'RING_LEFT' ? 'left' : 'top';
  const p = probe(ink, side);
  if (!p) return { solid: [], hole: null };
  const { holeR, outerR } = ringSize(content);
  // Hole just outside the plate (or 0.8 mm clear of the letters); the 2.5 mm wall overlaps them and welds.
  const d = (f.backingMm > 0 ? f.backingMm + holeR + 0.3 : holeR + 0.8) * s;
  const [cx, cy] = side === 'top' ? [p[0], p[1] - d] : [p[0] - d, p[1]];
  return { solid: [circle(cx, cy, outerR * s)], hole: circle(cx, cy, holeR * s) };
}

const invertMask = (m: Mask): Mask => ({ ...m, data: m.data.map((v) => (v ? 0 : 1)) });

function crop(m: Mask, pad: number, width: number, height: number): Mask {
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) data.set(m.data.subarray((y + pad) * m.width + pad, (y + pad) * m.width + pad + width), y * width);
  return { width, height, data };
}

/**
 * The backing plate: the ink grown by a ROUND radius (even width, round corners), as ONE piece. Letters further
 * apart than twice the plate width would give separate plates, so the gaps are closed (grow more, shrink back) with
 * a growing radius until the plate holds together; the outline elsewhere stays `radiusPx` from the ink.
 */
function backingPlate(ink: Mask, radiusPx: number, mmPerPx: number): Mask {
  const pieces = (m: Mask) => traceLoops(m).filter((l) => l.area > 0).length;
  let plate = fillHoles(dilateRound(ink, radiusPx));
  for (let closeMm = 2; pieces(plate) > 1 && closeMm <= 64; closeMm *= 2) {
    const k = closeMm / mmPerPx;
    // Padded, so the shrink step sees empty paper beyond the canvas edge (else the plate would stick to the edge).
    const pad = Math.ceil(radiusPx + k) + 2;
    // Memory / time guard: the padded canvas is worked on twice per round (distance transforms of 8 bytes a pixel).
    if ((ink.width + 2 * pad) * (ink.height + 2 * pad) > 12_000_000) break;
    const grown = dilateRound(padMask(ink, pad), radiusPx + k);
    plate = fillHoles(crop(invertMask(dilateRound(invertMask(grown), k)), pad, ink.width, ink.height));
  }
  if (pieces(plate) > 1) throw new InvalidImageError('The parts are too far apart for one plate: move them closer together or turn the plate off.');
  return plate;
}

/** The outline of `mask`, as one loop (its biggest outer edge). */
function outline(mask: Mask): Loop | null {
  return traceLoops(mask).filter((l) => l.area > 0).sort((a, b) => b.area - a.area)[0] ?? null;
}

/**
 * Ink mask -> drawing: weld, attachments, plate, tracing, CAM layers. `content` is the design's own box in mm
 * (reported as the artwork size). `singleLine` engraves centre lines instead of outlines.
 */
function finish(ink: Mask, c: Canvas, content: Box, f: Finishing, params: CncParams, singleLine: boolean): VectorDrawing {
  let mask = ink;
  if (f.weld && !singleLine) mask = closeMask(mask, Math.max(1, Math.round(0.35 / c.mmPerPx)));
  const { solid, hole } = attachmentShapes(mask, c, content, f);
  const extras: DrawingExtras = { bridges: f.bridges, holes: [], tight: true };
  let silhouette: Loop | null = null;

  // A ring or stick needs something to hold on to. Without a plate it is welded into the ink, which works when the
  // ink is one cut-out part; on an engrave preset (nothing would be cut) or when the letters are separate parts
  // (they would fall off), a slim plate is added instead.
  let backingMm = f.backingMm;
  let joined: Mask | null = null;
  if (backingMm === 0 && solid.length) {
    joined = { ...mask, data: Uint8Array.from(mask.data) };
    fillPolygons(joined, solid);
    if (hole) fillPolygons(joined, [hole], 0);
    const parts = traceLoops(joined).filter((l) => l.area > 0).length;
    if (presetProfile(params.preset).mode === 'ENGRAVE' || parts > 1) { backingMm = FORCED_PLATE_MM; joined = null; }
  }
  if (backingMm > 0) {
    const plate = backingPlate(mask, backingMm / c.mmPerPx, c.mmPerPx);
    fillPolygons(plate, solid);
    if (hole) fillPolygons(plate, [hole], 0);
    silhouette = outline(plate);
    if (hole) extras.holes!.push(hole);
  } else if (joined) {
    // No plate: the ring / stick are part of the letters, so the whole thing is one part (no bridges).
    mask = joined;
    extras.bridges = false;
  }

  let groups: ReturnType<typeof groupLoops> = [];
  let specks = 0;
  if (singleLine) {
    // Spurs shorter than ~1.5 stroke widths are thinning noise.
    extras.openEngrave = centerlines(mask, Math.round(1.2 / c.mmPerPx));
  } else {
    const minInk = Math.max(3, Math.round(params.minSpeckleMm2 / (c.mmPerPx * c.mmPerPx)));
    const stats = { specks: 0 };
    groups = groupLoops(traceLoops(cleanMask(mask, minInk, 3, stats)));
    specks = stats.specks;
  }
  if (groups.length === 0 && !(extras.openEngrave?.length)) throw new EmptyDesignError();

  const camParams: CncParams = {
    ...params,
    widthMm: c.width * c.mmPerPx,
    detail: 10,
    smoothing: 2,
    cutShape: silhouette ? 'SILHOUETTE' : 'NONE',
    offsetMm: Math.max(LIMITS.offsetMm.min, backingMm),
  };
  const drawing = buildDrawing(groups, c.width, c.height, camParams, silhouette, specks, extras);
  // Every shape was below the machine's minimum feature: no file (and no charge) for an empty drawing.
  if (drawing.paths.length === 0) throw new EmptyDesignError();
  return {
    ...drawing,
    artworkWidthMm: Math.round((content.maxX - content.minX) * 100) / 100,
    artworkHeightMm: Math.round((content.maxY - content.minY) * 100) / 100,
  };
}

/** "Text & signs": typed text in one of the library fonts. */
export function vectorizeText(design: CncTextDesign, params: CncParams, options: { preview?: boolean } = {}): VectorDrawing {
  const contours = layoutText({ text: design.text, fontId: design.fontId, sizeMm: design.sizeMm, letterSpacing: design.letterSpacing, lineSpacing: design.lineSpacing, align: design.align, curve: design.curve });
  const all = contours.flat();
  if (all.length < 3) throw new EmptyDesignError('Type some text first.');
  const content = bbox(all);
  const singleLine = !!FONT_LIBRARY[design.fontId].singleLine;
  // Engraved centre lines are not a part on their own: a ring or stick needs a plate to hold on to.
  const f: Finishing = singleLine && design.attachment !== 'NONE' && design.backingMm === 0 ? { ...design, backingMm: 3 } : design;
  const c = makeCanvas(content, f, !!options.preview);
  const ink = newMask(c.width, c.height);
  fillPolygons(ink, contours.map((poly) => poly.map(toPx(c))));
  return finish(ink, c, content, f, params, singleLine);
}

/** Hand-shake removal: a moving average (keeps the ends), then a Catmull-Rom curve through the points. */
export function smoothStroke(points: Pt[], passes: number): Pt[] {
  let cur = points;
  for (let k = 0; k < passes && cur.length > 2; k += 1) {
    cur = cur.map((p, i) => (i === 0 || i === cur.length - 1 ? p : [(cur[i - 1][0] + 2 * p[0] + cur[i + 1][0]) / 4, (cur[i - 1][1] + 2 * p[1] + cur[i + 1][1]) / 4] as Pt));
  }
  if (cur.length < 3 || passes === 0) return cur;
  const out: Pt[] = [cur[0]];
  for (let i = 0; i < cur.length - 1; i += 1) {
    const p0 = cur[Math.max(0, i - 1)]; const p1 = cur[i]; const p2 = cur[i + 1]; const p3 = cur[Math.min(cur.length - 1, i + 2)];
    for (let k = 1; k <= 4; k += 1) {
      const t = k / 4; const t2 = t * t; const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  return out;
}

/** "Drawing": strokes from the drawing board, scaled so the drawn ink is `widthMm` wide. */
export function vectorizeDrawing(design: CncDrawDesign, params: CncParams, options: { preview?: boolean } = {}): VectorDrawing {
  const strokes = design.strokes.map((s) => {
    const pts: Pt[] = [];
    for (let i = 0; i + 1 < s.points.length; i += 2) {
      // Repeated points add nothing but work.
      const last = pts[pts.length - 1];
      if (!last || last[0] !== s.points[i] || last[1] !== s.points[i + 1]) pts.push([s.points[i], s.points[i + 1]]);
    }
    return { pts: smoothStroke(pts, s.erase ? 0 : design.smoothing), r: s.width / 2, erase: s.erase };
  });
  const inkStrokes = strokes.filter((s) => !s.erase);
  if (inkStrokes.length === 0) throw new EmptyDesignError('Draw something first.');
  // Box of the ink in board units (the eraser cannot make it bigger).
  let box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const s of inkStrokes) {
    const b = bbox(s.pts);
    box = { minX: Math.min(box.minX, b.minX - s.r), minY: Math.min(box.minY, b.minY - s.r), maxX: Math.max(box.maxX, b.maxX + s.r), maxY: Math.max(box.maxY, b.maxY + s.r) };
  }
  const unit = design.widthMm / Math.max(1e-6, box.maxX - box.minX); // mm per board unit
  const content: Box = { minX: 0, minY: 0, maxX: design.widthMm, maxY: (box.maxY - box.minY) * unit };
  const c = makeCanvas(content, design, !!options.preview);
  const ink = newMask(c.width, c.height);
  const px = toPx(c);
  const painted = strokes.map((s) => ({ pts: s.pts.map(([x, y]) => px([(x - box.minX) * unit, (y - box.minY) * unit])), r: (s.r * unit) / c.mmPerPx, erase: s.erase }));
  // Work guard: painting visits each segment's box, so piled-up fat strokes could block the server for minutes.
  // A real drawing stays far below this budget (pixel visits); anything above is refused before painting.
  let work = 0;
  for (const s of painted) {
    for (let i = 0; i < s.pts.length; i += 1) {
      const a = s.pts[i]; const b = s.pts[Math.min(s.pts.length - 1, i + 1)];
      work += (Math.abs(b[0] - a[0]) + 2 * s.r + 2) * (Math.abs(b[1] - a[1]) + 2 * s.r + 2);
    }
  }
  if (work > 400_000_000) throw new DrawingTooComplexError();
  for (const s of painted) paintCapsules(ink, s.pts, s.r, s.erase ? 0 : 1);
  return finish(ink, c, content, design, params, false);
}
