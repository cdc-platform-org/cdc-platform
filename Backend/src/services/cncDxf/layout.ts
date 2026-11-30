/**
 * Photo to CNC DXF: turns traced loops into the cut / engrave paths of a material preset.
 * Exports: DrawingTooComplexError, buildDrawing.
 *
 *  WOOD_CUT         every ink shape is cut out (LAYER_CUT). An island of material inside a cut-out ring would drop out of
 *                   a stencil, so the ring is cut with bridges (small uncut gaps) that keep the island attached; an
 *                   island too small to bridge is left uncut (the ring is filled in) instead of falling out.
 *  LEATHER_ACRYLIC  the details are engraved (LAYER_ENGRAVE, closed outlines) and one outer contour is cut (LAYER_CUT).
 * Everything here works in millimetres with y pointing up (DXF convention).
 */
import { LAYER_CUT, LAYER_ENGRAVE, LIMITS, type CncParams, type Pt, type VectorDrawing, type VectorPath } from './types';
import { arcAt, bbox, carveGaps, nearestOnClosed, perimeter, polylineLength, signedArea, simplifyClosed, simplifyOpen, smoothClosed } from './geometry';
import type { Loop, LoopGroup } from './trace';

export class DrawingTooComplexError extends Error {
  constructor() {
    super('The drawing has too many points. Lower the detail.');
    this.name = 'DrawingTooComplexError';
  }
}

const MIN_FEATURE_MM = 0.6;
const MIN_AREA_MM2 = 0.3;

/** Lattice loop (pixels, y down) -> smoothed, simplified polygon in mm (y up). */
function toMm(loop: Loop, imgH: number, scale: number, params: CncParams, extraSmoothing = 0): Pt[] {
  const smooth = smoothClosed(loop.points, 1 + params.smoothing + extraSmoothing);
  const eps = 0.3 + (10 - params.detail) * 0.08;
  return simplifyClosed(smooth, eps).map(([x, y]) => [x * scale, (imgH - y) * scale] as Pt);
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

function woodPaths(groups: LoopGroup[], imgH: number, scale: number, params: CncParams): { paths: VectorPath[]; bridges: number } {
  const paths: VectorPath[] = [];
  let bridges = 0;
  for (const group of groups) {
    const outer = toMm(group.outer, imgH, scale, params);
    const b = bbox(outer);
    if (Math.min(b.maxX - b.minX, b.maxY - b.minY) < MIN_FEATURE_MM || Math.abs(signedArea(outer)) < MIN_AREA_MM2) continue;
    const islands: Pt[][] = [];
    for (const hole of group.holes) {
      const poly = toMm(hole, imgH, scale, params);
      const hb = bbox(poly);
      // Too small to bridge (or too small to cut at all): leave it filled rather than let it drop out.
      if (perimeter(poly) < 4 * params.bridgeMm || Math.abs(signedArea(poly)) < MIN_AREA_MM2 || Math.min(hb.maxX - hb.minX, hb.maxY - hb.minY) < MIN_FEATURE_MM) continue;
      islands.push(poly);
    }
    if (islands.length === 0) {
      paths.push({ layer: LAYER_CUT, closed: true, points: outer });
      continue;
    }
    const outerCentres: number[] = [];
    for (const island of islands) {
      const total = perimeter(island);
      const count = Math.min(6, Math.max(2, Math.round(total / 25)));
      const centres: number[] = [];
      for (let i = 0; i < count; i += 1) {
        const s = ((i + 0.5) * total) / count;
        centres.push(s);
        outerCentres.push(nearestOnClosed(outer, arcAt(island, s)).arc);
      }
      bridges += count;
      for (const piece of carveGaps(island, centres, params.bridgeMm)) paths.push({ layer: LAYER_CUT, closed: false, points: simplifyOpen(piece, 0.02) });
    }
    for (const piece of carveGaps(outer, outerCentres, params.bridgeMm)) paths.push({ layer: LAYER_CUT, closed: false, points: simplifyOpen(piece, 0.02) });
  }
  return { paths, bridges };
}

function leatherPaths(groups: LoopGroup[], imgW: number, imgH: number, scale: number, params: CncParams, silhouette: Loop | null): VectorPath[] {
  const paths: VectorPath[] = [];
  for (const group of groups) {
    for (const loop of [group.outer, ...group.holes]) {
      const poly = toMm(loop, imgH, scale, params);
      const b = bbox(poly);
      if (Math.min(b.maxX - b.minX, b.maxY - b.minY) < MIN_FEATURE_MM || Math.abs(signedArea(poly)) < MIN_AREA_MM2) continue;
      paths.push({ layer: LAYER_ENGRAVE, closed: true, points: poly });
    }
  }
  const width = imgW * scale;
  const height = imgH * scale;
  const margin = Math.max(3, width * 0.02);
  if (params.cutShape === 'SILHOUETTE' && silhouette) {
    paths.push({ layer: LAYER_CUT, closed: true, points: toMm(silhouette, imgH, scale, params, 4) });
  } else if (params.cutShape === 'OVAL') {
    // Scaled by sqrt(2) so the whole rectangular picture sits inside the ellipse.
    paths.push({ layer: LAYER_CUT, closed: true, points: ellipse(width / 2, height / 2, (width / 2 + margin) * Math.SQRT2, (height / 2 + margin) * Math.SQRT2) });
  } else {
    paths.push({ layer: LAYER_CUT, closed: true, points: roundedRect(-margin, -margin, width + margin, height + margin, Math.min(width, height) * 0.06) });
  }
  return paths;
}

export function buildDrawing(groups: LoopGroup[], imgW: number, imgH: number, params: CncParams, silhouette: Loop | null = null): VectorDrawing {
  const scale = params.widthMm / imgW;
  const heightMm = Math.round(imgH * scale * 100) / 100;
  let bridges = 0;
  let paths: VectorPath[];
  if (params.preset === 'WOOD_CUT') {
    const wood = woodPaths(groups, imgH, scale, params);
    paths = wood.paths;
    bridges = wood.bridges;
  } else {
    paths = leatherPaths(groups, imgW, imgH, scale, params, silhouette);
  }
  const points = paths.reduce((n, p) => n + p.points.length, 0);
  if (points > LIMITS.maxPoints) throw new DrawingTooComplexError();
  const lengthOf = (layer: string) => paths.filter((p) => p.layer === layer).reduce((sum, p) => sum + polylineLength(p.closed ? [...p.points, p.points[0]] : p.points), 0);
  return {
    widthMm: params.widthMm,
    heightMm,
    paths,
    stats: { contours: paths.length, bridges, points, cutLengthMm: Math.round(lengthOf(LAYER_CUT)), engraveLengthMm: Math.round(lengthOf(LAYER_ENGRAVE)) },
  };
}
