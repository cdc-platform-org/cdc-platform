/**
 * Photo to CNC DXF: vector cleanup before the file is written.
 * Exports: cleanupPaths, mirrorAndAnchor.
 *
 * cleanupPaths     drops repeated / zero-length nodes, removes duplicate paths (the same line twice makes a laser
 *                  burn it twice), removes an engrave outline that lies on a cut line (the cut wins), and joins open
 *                  pieces whose ends meet into one polyline (fewer pierces and stops).
 * mirrorAndAnchor  optional left-right flip, then moves the whole drawing so its lower-left corner is exactly (0,0).
 * Node optimisation (Ramer-Douglas-Peucker) happens earlier, per contour, in layout.ts.
 */
import { LAYER_CUT, type Pt, type VectorPath } from './types';
import { bbox, drawingExtents, signedArea } from './geometry';

const SAME_POINT_MM = 0.001;

function dedupeNodes(path: VectorPath): VectorPath {
  const out: Pt[] = [];
  for (const p of path.points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > SAME_POINT_MM) out.push(p);
  }
  if (path.closed && out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= SAME_POINT_MM) out.pop();
  return { ...path, points: out };
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** True when every node of `a` lies within `tol` of the polyline `b`. */
function nodesOnPath(a: VectorPath, b: VectorPath, tol: number): boolean {
  const pts = b.points;
  const segs = b.closed ? pts.length : pts.length - 1;
  for (const p of a.points) {
    let near = false;
    for (let i = 0; i < segs && !near; i += 1) near = distToSegment(p, pts[i], pts[(i + 1) % pts.length]) <= tol;
    if (!near) return false;
  }
  return true;
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Same geometry (both ways, within `tol`), whatever the start node or direction. Bounded work per pair. */
function sameGeometry(a: VectorPath, ba: Box, b: VectorPath, bb: Box, tol: number): boolean {
  if (a.points.length * b.points.length > 4_000_000) return false;
  if (Math.abs(ba.minX - bb.minX) > tol || Math.abs(ba.minY - bb.minY) > tol || Math.abs(ba.maxX - bb.maxX) > tol || Math.abs(ba.maxY - bb.maxY) > tol) return false;
  // On one layer two loops with opposite winding are an outline and its hole (a thin ring), never a duplicate.
  if (a.closed && a.layer === b.layer && Math.sign(signedArea(a.points)) !== Math.sign(signedArea(b.points))) return false;
  return nodesOnPath(a, b, tol) && nodesOnPath(b, a, tol);
}

/**
 * Chains open pieces of the same layer whose ends meet (within `tol`) into one polyline, using a grid of the end
 * nodes so a drawing with thousands of pieces stays fast. A chain whose two ends meet becomes a closed path.
 */
const orderOf = (p: VectorPath) => (p as Ordered).order ?? 0;

function joinOpenPieces(paths: VectorPath[], tol: number): { paths: VectorPath[]; joined: number } {
  const closed = paths.filter((p) => p.closed);
  const open: Array<VectorPath | null> = paths.filter((p) => !p.closed).map((p) => ({ ...p, points: p.points.slice() }));
  const cell = (pt: Pt) => `${Math.floor(pt[0] / tol)}:${Math.floor(pt[1] / tol)}`;
  const grid = new Map<string, Set<number>>();
  const index = (i: number, pt: Pt, add: boolean) => {
    const key = cell(pt);
    if (add) { if (!grid.has(key)) grid.set(key, new Set()); grid.get(key)!.add(i); } else grid.get(key)?.delete(i);
  };
  const ends = (p: VectorPath): [Pt, Pt] => [p.points[0], p.points[p.points.length - 1]];
  open.forEach((p, i) => { if (p) for (const e of ends(p)) index(i, e, true); });
  const near = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
  /** Another live piece (same layer) with an end near `pt`. */
  const partner = (i: number, pt: Pt): number => {
    const cx = Math.floor(pt[0] / tol); const cy = Math.floor(pt[1] / tol);
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
      for (const j of grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
        const q = open[j];
        if (j === i || !q || q.layer !== open[i]!.layer) continue;
        if (ends(q).some((e) => near(e, pt))) return j;
      }
    }
    return -1;
  };
  let joined = 0;
  for (let i = 0; i < open.length; i += 1) {
    if (!open[i]) continue;
    for (;;) {
      const a = open[i]!;
      const [aS, aE] = ends(a);
      let j = partner(i, aE);
      let atEnd = true;
      if (j < 0) { j = partner(i, aS); atEnd = false; }
      if (j < 0) break;
      const b = open[j]!;
      const [bS, bE] = ends(b);
      for (const e of ends(a)) index(i, e, false);
      for (const e of ends(b)) index(j, e, false);
      let chain: Pt[];
      if (atEnd) chain = near(aE, bS) ? [...a.points, ...b.points.slice(1)] : [...a.points, ...b.points.slice(0, -1).reverse()];
      else chain = near(aS, bE) ? [...b.points, ...a.points.slice(1)] : [...b.points.slice().reverse(), ...a.points.slice(1)];
      open[i] = { ...a, points: chain, order: Math.min(orderOf(a), orderOf(b)) } as VectorPath;
      open[j] = null;
      for (const e of ends(open[i]!)) index(i, e, true);
      joined += 1;
    }
  }
  const out: VectorPath[] = [];
  for (const p of open) {
    if (!p) continue;
    if (p.points.length > 3 && near(p.points[0], p.points[p.points.length - 1])) out.push({ ...p, points: p.points.slice(0, -1), closed: true });
    else out.push(p);
  }
  return { paths: [...closed, ...out], joined };
}

type Ordered = VectorPath & { order: number };

/** Paths a single drawing may hold before cleanup; beyond this the drawing is refused as too complex. */
export const MAX_PATHS = 20_000;
/** Duplicates must coincide within this (not the user's RDP tolerance, which can be wider than a thin stroke). */
const DUPLICATE_TOL_MM = 0.02;

/**
 * Keeps the order the layout wrote (engraving and interior cuts first, the outer frame last), because many
 * controllers run a file top to bottom: cutting the part loose first would let it shift before the rest is done.
 */
export function cleanupPaths(paths: VectorPath[], toleranceMm: number): { paths: VectorPath[]; duplicatesRemoved: number; joinedSegments: number } {
  const cleaned: Ordered[] = paths.map((p, order) => ({ ...dedupeNodes(p), order })).filter((p) => p.points.length >= 2);
  let duplicatesRemoved = 0;
  // Buckets by the rounded left edge, so each path is compared only with paths that could coincide with it.
  const cell = 1;
  const buckets = new Map<number, Array<{ path: Ordered; box: Box }>>();
  const kept: Ordered[] = [];
  // Cut lines are examined first, so an engrave outline lying on a cut line is the one dropped.
  const examine = [...cleaned.filter((p) => p.layer === LAYER_CUT), ...cleaned.filter((p) => p.layer !== LAYER_CUT)];
  for (const path of examine) {
    const box = bbox(path.points);
    const key = Math.floor(box.minX / cell);
    let duplicate = false;
    for (let k = key - 1; k <= key + 1 && !duplicate; k += 1) {
      for (const other of buckets.get(k) ?? []) {
        if (other.path.closed === path.closed && sameGeometry(other.path, other.box, path, box, DUPLICATE_TOL_MM)) { duplicate = true; break; }
      }
    }
    if (duplicate) { duplicatesRemoved += 1; continue; }
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push({ path, box });
    kept.push(path);
  }
  const { paths: joinedPaths, joined } = joinOpenPieces(kept, Math.min(Math.max(0.01, toleranceMm), 0.02));
  const ordered = joinedPaths.slice().sort((a, b) => orderOf(a) - orderOf(b)).map(({ layer, closed, points }) => ({ layer, closed, points }));
  return { paths: ordered, duplicatesRemoved, joinedSegments: joined };
}

/**
 * Optional mirror, then a shift so the drawing's lower-left corner is exactly (0,0). Returns the overall size.
 * `tight`: measure the paths only (text and drawings sit on a canvas with spare margin), not the picture rectangle.
 */
export function mirrorAndAnchor(paths: VectorPath[], artworkW: number, artworkH: number, mirror: boolean, tight = false): { paths: VectorPath[]; width: number; height: number } {
  const ext = tight && paths.length ? bbox(paths.flatMap((p) => p.points)) : drawingExtents(paths, artworkW, artworkH);
  const flipX = (x: number) => (mirror ? ext.maxX + ext.minX - x : x);
  const r = (v: number) => Math.round(v * 10000) / 10000;
  const moved = paths.map((p) => {
    const pts = p.points.map(([x, y]) => [r(flipX(x) - ext.minX), r(y - ext.minY)] as Pt);
    return { ...p, points: mirror ? pts.reverse() : pts };
  });
  return { paths: moved, width: r(ext.maxX - ext.minX), height: r(ext.maxY - ext.minY) };
}
