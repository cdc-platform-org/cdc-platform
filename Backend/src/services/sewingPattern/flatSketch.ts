/**
 * Sewing pattern studio — technical flat sketch (front and back) built from the real middle-size pieces.
 * Exports: flatSketch.
 *
 * The torso is the stitch outline of the front/back block mirrored across the centre line; sleeves are attached at the
 * shoulder tip with the sleeve block's real length and hem width. It is a schematic "flat", like the ones on commercial
 * pattern cover sheets, not a photograph.
 */
import { buildPieces } from './blocks';
import { bbox, flatten, mirrorX, P } from './geometry';
import { sizesFor } from './sizes';
import type { Prim } from './drawing';
import type { PatternSpec, Point } from './types';

const STROKE = { stroke: '#111827', width: 0.5 };

function silhouette(half: Point[]): Point[] {
  return [...half, ...mirrorX(half).reverse()];
}

/** Primitives for one view centred on x = 0 with its top at y = 0 (mm, real size of the middle size). */
export function flatSketch(spec: PatternSpec, view: 'front' | 'back'): Prim[] {
  const sizes = sizesFor(spec.range, spec.sizes);
  const mid = sizes[Math.floor((sizes.length - 1) / 2)];
  const pieces = buildPieces(spec.garment, mid);
  const prims: Prim[] = [];
  const bodyId = spec.garment === 'skirt' ? (view === 'front' ? 'skirt-front' : 'skirt-back') : spec.garment === 'tote' ? 'bag-panel' : view;
  const body = pieces.find((p) => p.id === bodyId);
  if (!body) return prims;
  const { pts } = flatten(body.edges);
  prims.push({ t: 'poly', pts: silhouette(pts), closed: true, style: { ...STROKE, fill: '#f9fafb' } });

  const sleeve = pieces.find((p) => p.id === 'sleeve');
  if (sleeve && (spec.garment === 'tshirt' || spec.garment === 'hoodie')) {
    const edges = body.edges;
    const tip = edges[1].pts[edges[1].pts.length - 1];
    const underarm = edges[2].pts[edges[2].pts.length - 1];
    const sb = bbox(flatten(sleeve.edges).pts);
    const length = sb.h * 0.82;
    const hem = sleeve.edges[3];
    const hemHalf = Math.min(Math.abs(hem.pts[0].x - hem.pts[1].x) / 2, Math.hypot(tip.x - underarm.x, tip.y - underarm.y) * 0.45);
    const d = P(Math.sin(0.5), Math.cos(0.5)); // hangs down and out
    const perp = P(-d.y, d.x);
    const c = P((tip.x + underarm.x) / 2 + d.x * length, (tip.y + underarm.y) / 2 + d.y * length);
    const right = [tip, P(c.x - perp.x * hemHalf, c.y - perp.y * hemHalf), P(c.x + perp.x * hemHalf, c.y + perp.y * hemHalf), underarm];
    prims.push({ t: 'poly', pts: right, closed: true, style: { ...STROKE, fill: '#f9fafb' } });
    prims.push({ t: 'poly', pts: mirrorX(right), closed: true, style: { ...STROKE, fill: '#f9fafb' } });
  }
  // Centre line: zip for the hoodie front, grain-style dash otherwise.
  const bb = bbox(pts);
  if (spec.garment === 'hoodie' && view === 'front') prims.push({ t: 'poly', pts: [P(0, edgeTopY(pts)), P(0, bb.maxY)], closed: false, style: { stroke: '#dc2626', width: 0.6, dash: [2, 1.5] } });
  if (spec.garment === 'hoodie') {
    const hood = pieces.find((p) => p.id === 'hood');
    if (hood) {
      const hb = bbox(flatten(hood.edges).pts);
      const w = hb.w * 0.5;
      prims.push({ t: 'poly', pts: [P(-w, 4), P(-w * 0.9, -hb.h * 0.55), P(0, -hb.h * 0.72), P(w * 0.9, -hb.h * 0.55), P(w, 4)], closed: false, style: { stroke: '#6b7280', width: 0.45, dash: [2, 1.2] } });
    }
  }
  return prims;
}

const edgeTopY = (pts: Point[]) => Math.min(...pts.map((p) => p.y));

/** Bounding box of a primitive list (for centring). */
export function primsBox(prims: Prim[]) {
  const pts: Point[] = [];
  for (const p of prims) if (p.t === 'poly') pts.push(...p.pts);
  return bbox(pts);
}
