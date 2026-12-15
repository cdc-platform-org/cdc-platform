/**
 * Photo to CNC DXF: turns traced loops into the CUT / ENGRAVE paths of a material preset (presets.ts).
 * Exports: DrawingTooComplexError, buildDrawing.
 *
 *  STENCIL  every ink shape is cut out (CUT). An island of material inside a cut-out ring would drop out, so the ring
 *           is cut with bridges (small uncut gaps) that keep the island attached; an island too small to bridge is
 *           left uncut (the ring is filled in) instead of falling out.
 *  ENGRAVE  the details are engraved (ENGRAVE, closed outlines) and one outer contour is cut (CUT).
 * Either mode can add an outer cut contour (cutShape: rounded rectangle, oval, or the subject's outline grown by
 * offsetMm). Each contour is smoothed, then node-optimised with Ramer-Douglas-Peucker at params.toleranceMm;
 * shapes under the preset's minimum feature size or the dust filter are dropped. Then optimize.ts removes
 * duplicates, joins touching pieces, mirrors if asked and anchors the drawing at (0,0).
 * Everything here works in millimetres with y pointing up (DXF convention).
 */
import { LAYER_CUT, LAYER_ENGRAVE, LAYER_ENGRAVE_LINE, LIMITS, type CncParams, type Layer, type LayerStats, type Pt, type VectorDrawing, type VectorPath } from './types';
import { fitPolyline } from './bezier';
import { arcAt, bbox, carveGaps, curveClosed, nearestOnClosed, perimeter, polylineLength, signedArea, simplifyClosed, simplifyOpen, smoothClosed } from './geometry';
import { presetProfile } from './presets';
import { MAX_PATHS, cleanupPaths, mirrorAndAnchor } from './optimize';
import type { Loop, LoopGroup } from './trace';

export class DrawingTooComplexError extends Error {
  constructor() {
    super('The drawing has too many points. Lower the detail.');
    this.name = 'DrawingTooComplexError';
  }
}

interface Ctx { imgH: number; scale: number; params: CncParams; minFeatureMm: number; minAreaMm2: number; rawPoints: number; specks: number; fit: boolean }

/** Lattice loop (pixels, y down) -> smoothed, RDP-optimised, curve-refined polygon in mm (y up). */
function toMm(loop: Loop, ctx: Ctx, extraSmoothing = 0): Pt[] {
  ctx.rawPoints += loop.points.length;
  const smooth = smoothClosed(loop.points, 1 + ctx.params.smoothing + extraSmoothing);
  if (ctx.fit) {
    // Trace core v2: Bezier-fit the dense outline in mm, flattened to chords only where it bends (bezier.ts).
    return fitPolyline(smooth.map(([x, y]) => [x * ctx.scale, (ctx.imgH - y) * ctx.scale] as Pt), Math.max(0.01, ctx.params.toleranceMm), true);
  }
  // A light pass in pixels removes the lattice staircase; the user's tolerance then works in real millimetres.
  const px = simplifyClosed(smooth, 0.25 + (10 - ctx.params.detail) * 0.05);
  const mm = px.map(([x, y]) => [x * ctx.scale, (ctx.imgH - y) * ctx.scale] as Pt);
  // RDP keeps few nodes; the curve pass then puts smooth arcs back between them (no visible facets when zoomed).
  return curveClosed(simplifyClosed(mm, ctx.params.toleranceMm), Math.max(0.005, ctx.params.toleranceMm / 4));
}

/** Too small for the machine (narrower than its minimum feature) or below the dust filter. */
function tooSmall(poly: Pt[], ctx: Ctx): boolean {
  if (poly.length < 3) return true;
  const b = bbox(poly);
  return Math.min(b.maxX - b.minX, b.maxY - b.minY) < ctx.minFeatureMm || Math.abs(signedArea(poly)) < ctx.minAreaMm2;
}

function roundedRect(x0: number, y0: number, x1: number, y1: number, radius: number): Pt[] {
  const r = Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2);
  const pts: Pt[] = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let k = 0; k <= 8; k += 1) {
      const a = from + (Math.PI / 2) * (k / 8);
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  corner(x1 - r, y1 - r, 0);
  corner(x0 + r, y1 - r, Math.PI / 2);
  corner(x0 + r, y0 + r, Math.PI);
  corner(x1 - r, y0 + r, (Math.PI * 3) / 2);
  return pts;
}

function ellipse(cx: number, cy: number, rx: number, ry: number): Pt[] {
  const n = 120;
  return Array.from({ length: n }, (_, i) => [cx + rx * Math.cos((2 * Math.PI * i) / n), cy + ry * Math.sin((2 * Math.PI * i) / n)] as Pt);
}

function stencilPaths(groups: LoopGroup[], ctx: Ctx, withBridges: boolean): { paths: VectorPath[]; bridges: number } {
  const { params } = ctx;
  const paths: VectorPath[] = [];
  let bridges = 0;
  for (const group of groups) {
    const outer = toMm(group.outer, ctx);
    if (tooSmall(outer, ctx)) { ctx.specks += 1; continue; }
    if (!withBridges) {
      // A cut-out PART (welded name, cake topper): its outline and every counter are cut whole; counters drop out.
      paths.push({ layer: LAYER_CUT, closed: true, points: outer });
      for (const hole of group.holes) {
        const poly = toMm(hole, ctx);
        if (!tooSmall(poly, ctx)) paths.push({ layer: LAYER_CUT, closed: true, points: poly });
      }
      continue;
    }
    const islands: Pt[][] = [];
    for (const hole of group.holes) {
      const poly = toMm(hole, ctx);
      // Too small to bridge (or too small to cut at all): leave it filled rather than let it drop out.
      if (tooSmall(poly, ctx) || perimeter(poly) < 4 * params.bridgeMm) continue;
      islands.push(poly);
    }
    if (islands.length === 0) {
      paths.push({ layer: LAYER_CUT, closed: true, points: outer });
      continue;
    }
    const outerCentres: number[] = [];
    for (const island of islands) {
      const total = perimeter(island);
      // At least 2 bridges (one tab can snap or act as a hinge), one per ~20 mm of ring, at most 8.
      const count = Math.min(8, Math.max(2, Math.round(total / 20)));
      const centres: number[] = [];
      for (let i = 0; i < count; i += 1) {
        const s = ((i + 0.5) * total) / count;
        centres.push(s);
        outerCentres.push(nearestOnClosed(outer, arcAt(island, s)).arc);
      }
      bridges += count;
      for (const piece of carveGaps(island, centres, params.bridgeMm)) paths.push({ layer: LAYER_CUT, closed: false, points: simplifyOpen(piece, Math.max(0.005, params.toleranceMm / 4)) });
    }
    for (const piece of carveGaps(outer, outerCentres, params.bridgeMm)) paths.push({ layer: LAYER_CUT, closed: false, points: simplifyOpen(piece, Math.max(0.005, params.toleranceMm / 4)) });
  }
  return { paths, bridges };
}

function engravePaths(groups: LoopGroup[], ctx: Ctx): VectorPath[] {
  const paths: VectorPath[] = [];
  for (const group of groups) {
    for (const loop of [group.outer, ...group.holes]) {
      const poly = toMm(loop, ctx);
      if (tooSmall(poly, ctx)) { ctx.specks += 1; continue; }
      paths.push({ layer: LAYER_ENGRAVE, closed: true, points: poly });
    }
  }
  return paths;
}

/** The outer cut contour around the artwork, or null for cutShape NONE. */
function outerContour(width: number, height: number, ctx: Ctx, silhouette: Loop | null): Pt[] | null {
  const { cutShape, offsetMm } = ctx.params;
  if (cutShape === 'SILHOUETTE') return silhouette ? toMm(silhouette, ctx, 4) : null;
  if (cutShape === 'OVAL') {
    // An ellipse through the picture's corners is the rectangle scaled by sqrt(2); the offset is added outside it.
    return ellipse(width / 2, height / 2, (width / 2) * Math.SQRT2 + offsetMm, (height / 2) * Math.SQRT2 + offsetMm);
  }
  if (cutShape === 'RECT') return roundedRect(-offsetMm, -offsetMm, width + offsetMm, height + offsetMm, Math.min(width, height) * 0.06);
  return null;
}

function layerStats(paths: VectorPath[], layer: Layer): LayerStats {
  const own = paths.filter((p) => p.layer === layer);
  return {
    paths: own.length,
    nodes: own.reduce((n, p) => n + p.points.length, 0),
    lengthMm: Math.round(own.reduce((sum, p) => sum + polylineLength(p.closed ? [...p.points, p.points[0]] : p.points), 0)),
  };
}

/**
 * Extras of the text and drawing tabs (designs.ts), all in pixels with y down like the loops:
 *  bridges       false = STENCIL presets cut shapes out as parts (no bridges); default true.
 *  openEngrave   centre lines of the Single-Line font, engraved as open polylines.
 *  holes         extra closed CUT loops (the keychain ring's hole).
 *  tight         the file is as big as the paths (the canvas around a text has spare margin).
 *  strokeLines   photo ENGRAVE: centre lines of strokes (mask pixels), written on ENGRAVE_LINE; passing it (even empty)
 *                also switches the outlines to Bezier fitting. Absent = the classic outline pipeline.
 */
export interface DrawingExtras { bridges?: boolean; openEngrave?: Pt[][]; holes?: Pt[][]; tight?: boolean; strokeLines?: Pt[][] }

/**
 * `silhouette` is the subject's outline already grown by offsetMm (index.ts), used for cutShape SILHOUETTE.
 * `specksInMask` is how many ink specks the pixel dust filter removed before tracing.
 */
export function buildDrawing(groups: LoopGroup[], imgW: number, imgH: number, params: CncParams, silhouette: Loop | null = null, specksInMask = 0, extras: DrawingExtras = {}): VectorDrawing {
  const profile = presetProfile(params.preset);
  const scale = params.widthMm / imgW;
  const ctx: Ctx = { imgH, scale, params, minFeatureMm: profile.minFeatureMm, minAreaMm2: Math.max(0.05, params.minSpeckleMm2), rawPoints: 0, specks: specksInMask, fit: extras.strokeLines !== undefined };
  const width = params.widthMm;
  const height = imgH * scale;
  let bridges = 0;
  let paths: VectorPath[];
  if ((params.mode ?? profile.mode) === 'STENCIL') {
    const stencil = stencilPaths(groups, ctx, extras.bridges !== false);
    paths = stencil.paths;
    bridges = stencil.bridges;
  } else {
    paths = engravePaths(groups, ctx);
  }
  const px = ([x, y]: Pt): Pt => [x * scale, (imgH - y) * scale];
  for (const line of extras.openEngrave ?? []) {
    const mm = simplifyOpen(line.map(px), params.toleranceMm);
    if (mm.length >= 2 && polylineLength(mm) >= ctx.minFeatureMm) paths.push({ layer: LAYER_ENGRAVE, closed: false, points: mm });
  }
  const minLineMm = Math.max(1.2, profile.minFeatureMm * 3);
  for (const line of extras.strokeLines ?? []) {
    const mm = fitPolyline(line.map(px), Math.max(0.01, params.toleranceMm), false);
    if (mm.length >= 2 && polylineLength(mm) >= minLineMm) paths.push({ layer: LAYER_ENGRAVE_LINE, closed: false, points: mm });
    else ctx.specks += 1;
  }
  for (const hole of extras.holes ?? []) paths.push({ layer: LAYER_CUT, closed: true, points: hole.map(px) });
  const frame = outerContour(width, height, ctx, silhouette);
  if (frame) paths.push({ layer: LAYER_CUT, closed: true, points: frame });

  // Checked before cleanup too: duplicate detection is the costly step, and a drawing this busy is not cuttable anyway.
  if (paths.length > MAX_PATHS) throw new DrawingTooComplexError();
  const cleaned = cleanupPaths(paths, params.toleranceMm);
  const anchored = mirrorAndAnchor(cleaned.paths, width, height, params.mirror, !!extras.tight);
  const points = anchored.paths.reduce((n, p) => n + p.points.length, 0);
  if (points > LIMITS.maxPoints) throw new DrawingTooComplexError();
  const layers = { CUT: layerStats(anchored.paths, LAYER_CUT), ENGRAVE: layerStats(anchored.paths, LAYER_ENGRAVE), ENGRAVE_LINE: layerStats(anchored.paths, LAYER_ENGRAVE_LINE) };
  return {
    widthMm: anchored.width,
    heightMm: anchored.height,
    artworkWidthMm: Math.round(width * 100) / 100,
    artworkHeightMm: Math.round(height * 100) / 100,
    paths: anchored.paths,
    stats: {
      contours: anchored.paths.length,
      bridges,
      points,
      rawPoints: Math.max(ctx.rawPoints, points),
      cutLengthMm: layers.CUT.lengthMm,
      engraveLengthMm: layers.ENGRAVE.lengthMm + layers.ENGRAVE_LINE.lengthMm,
      specksRemoved: ctx.specks,
      duplicatesRemoved: cleaned.duplicatesRemoved,
      joinedSegments: cleaned.joinedSegments,
      layers,
    },
  };
}
