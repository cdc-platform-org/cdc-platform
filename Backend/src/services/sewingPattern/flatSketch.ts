/**
 * Sewing pattern studio — technical flat sketch (front and back) built from the real middle-size pieces.
 * Exports: flatSketch.
 *
 * The torso is the stitch outline of the front/back block mirrored across the centre line; sleeves are attached at the
 * shoulder tip with the sleeve block's real length and hem width. It is a schematic "flat", like the ones on commercial
 * pattern cover sheets, not a photograph.
 */
import { buildPieces } from './garments';
import { bbox, flatten, mirrorX, P } from './geometry';
import { sizesFor } from './sizes';
import type { Prim } from './drawing';
import type { PatternSpec, Point } from './types';

const STROKE = { stroke: '#111827', width: 0.5 };

// Which piece is the main body of each view, and which garments are drawn as a mirrored half (everything else as-is).
const BODY_ID: Partial<Record<string, { front: string; back: string }>> = {
  skirt: { front: 'skirt-front', back: 'skirt-back' },
  tote: { front: 'bag-panel', back: 'bag-panel' },
  trousers: { front: 'leg-front', back: 'leg-back' },
  joggers: { front: 'leg-front', back: 'leg-back' },
  shorts: { front: 'leg-front', back: 'leg-back' },
  apron: { front: 'apron-body', back: 'apron-body' },
  hat: { front: 'brim', back: 'brim' },
  scarf: { front: 'scarf-panel', back: 'scarf-panel' },
};
const MIRRORED = new Set(['tshirt', 'dress', 'skirt', 'hoodie', 'vest', 'jacket', 'shirt', 'apron', 'sweatshirt', 'tracksuit']);

function silhouette(half: Point[]): Point[] {
  return [...half, ...mirrorX(half).reverse()];
}

/** Named seam / edge polylines of the flat (same frame as the primitives): neck, shoulder, armhole, side, hem, centre, ... */
export type FlatMarks = Record<string, Point[][]>;

/** Primitives for one view centred on x = 0 with its top at y = 0 (mm, real size of the middle size). */
export function flatSketch(spec: PatternSpec, view: 'front' | 'back'): Prim[] {
  return flatSketchMarks(spec, view).prims;
}

/** The flat plus its seam lines by name — the step illustrations highlight them (shoulder seam, side seams, hem, ...). */
export function flatSketchMarks(spec: PatternSpec, view: 'front' | 'back'): { prims: Prim[]; marks: FlatMarks } {
  const sizes = sizesFor(spec.range, spec.sizes);
  const mid = sizes[Math.floor((sizes.length - 1) / 2)];
  const pieces = buildPieces(spec.garment, mid);
  const prims: Prim[] = [];
  const marks: FlatMarks = {};
  const both = (name: string, line: Point[]) => {
    marks[name] = [line, mirrorX(line)];
  };
  const bodyId = BODY_ID[spec.garment]?.[view] ?? view;
  const body = pieces.find((p) => p.id === bodyId);
  if (!body) return { prims, marks };
  const { pts } = flatten(body.edges);
  const fill = { ...STROKE, fill: '#f9fafb' };
  if (spec.garment === 'trousers' || spec.garment === 'shorts' || spec.garment === 'joggers') {
    // A leg block hangs from the centre line: shift so the crotch point sits on x = 0, then mirror for the other leg.
    const leg = pts.map((p) => P(p.x - bbox(pts).minX, p.y));
    prims.push({ t: 'poly', pts: leg, closed: true, style: fill }, { t: 'poly', pts: mirrorX(leg), closed: true, style: fill });
    const minX = bbox(pts).minX;
    ['waist', 'side', 'hem', 'inseam', 'crotch'].forEach((name, i) => body.edges[i] && both(name, body.edges[i].pts.map((q) => P(q.x - minX, q.y))));
    return { prims, marks };
  }
  if (!MIRRORED.has(spec.garment)) {
    prims.push({ t: 'poly', pts, closed: true, style: fill });
    marks.outline = [pts];
    return { prims, marks };
  }
  prims.push({ t: 'poly', pts: silhouette(pts), closed: true, style: fill });
  marks.outline = [silhouette(pts)];
  if (['skirt'].includes(spec.garment)) ['waist', 'side', 'hem'].forEach((name, i) => both(name, body.edges[i].pts));
  else if (spec.garment !== 'apron') ['neck', 'shoulder', 'armhole', 'side', 'hem'].forEach((name, i) => both(name, body.edges[i].pts));
  marks.centre = [[P(0, Math.min(...pts.map((q) => q.y))), P(0, Math.max(...pts.map((q) => q.y)))]];

  const sleeve = pieces.find((p) => p.id === 'sleeve');
  if (sleeve && ['tshirt', 'hoodie', 'jacket', 'shirt', 'sweatshirt', 'tracksuit'].includes(spec.garment)) {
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
    both('sleeveHem', [right[1], right[2]]);
  }
  // Centre line: zip for the hoodie front, grain-style dash otherwise.
  const bb = bbox(pts);
  if (['hoodie', 'jacket', 'vest', 'shirt'].includes(spec.garment) && view === 'front') prims.push({ t: 'poly', pts: [P(0, edgeTopY(pts)), P(0, bb.maxY)], closed: false, style: { stroke: '#dc2626', width: 0.6, dash: [2, 1.5] } });
  if (spec.garment === 'hoodie') {
    const hood = pieces.find((p) => p.id === 'hood');
    if (hood) {
      const hb = bbox(flatten(hood.edges).pts);
      const w = hb.w * 0.5;
      prims.push({ t: 'poly', pts: [P(-w, 4), P(-w * 0.9, -hb.h * 0.55), P(0, -hb.h * 0.72), P(w * 0.9, -hb.h * 0.55), P(w, 4)], closed: false, style: { stroke: '#6b7280', width: 0.45, dash: [2, 1.2] } });
    }
  }
  return { prims, marks };
}

const edgeTopY = (pts: Point[]) => Math.min(...pts.map((p) => p.y));

/** Bounding box of a primitive list (for centring). */
export function primsBox(prims: Prim[]) {
  const pts: Point[] = [];
  for (const p of prims) if (p.t === 'poly') pts.push(...p.pts);
  return bbox(pts);
}
