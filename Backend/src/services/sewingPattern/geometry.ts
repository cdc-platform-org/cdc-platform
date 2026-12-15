/**
 * Sewing pattern studio — small 2-D geometry kit (mm, y down).
 * Exports: curve, line, flatten, polygonArea, bbox, translate, mirrorX, offsetPolygon, polyLength, centroid.
 *
 * `offsetPolygon` is what turns a sewing line into a cutting line: each edge moves outward by its own
 * allowance (0 on a fold) and neighbouring offset lines meet in a mitred corner.
 */
import type { OutlineEdge, Point } from './types';

export const P = (x: number, y: number): Point => ({ x, y });

/** Points along a cubic Bézier, endpoints included. */
export function curve(p0: Point, c1: Point, c2: Point, p3: Point, steps = 12): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push(P(u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x, u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y));
  }
  return out;
}

export const line = (a: Point, b: Point): Point[] => [a, b];

/**
 * Joins the edges into one closed polygon plus the allowance kind of every segment (segment i = pts[i] → pts[i+1 mod n]).
 * Edge k must end where edge k+1 starts, and the last edge where the first starts: each edge contributes all its points
 * except the last one, which is the next edge's first.
 */
export function flatten(edges: OutlineEdge[]): { pts: Point[]; kinds: OutlineEdge['kind'][] } {
  const pts: Point[] = [];
  const kinds: OutlineEdge['kind'][] = [];
  for (const e of edges) {
    for (let i = 0; i < e.pts.length - 1; i++) {
      pts.push(e.pts[i]);
      kinds.push(e.kind);
    }
  }
  return { pts, kinds };
}

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function polyLength(pts: Point[], closed = false): number {
  let sum = 0;
  for (let i = 0; i < pts.length - 1; i++) sum += dist(pts[i], pts[i + 1]);
  if (closed && pts.length > 1) sum += dist(pts[pts.length - 1], pts[0]);
  return sum;
}

/** Signed area (positive = clockwise on a y-down screen). */
export function polygonArea(pts: Point[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function bbox(pts: Point[]): { minX: number; minY: number; maxX: number; maxY: number; w: number; h: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

export const translate = (pts: Point[], dx: number, dy: number): Point[] => pts.map((p) => P(p.x + dx, p.y + dy));

/** Mirror across the vertical line x = axis. */
export const mirrorX = (pts: Point[], axis = 0): Point[] => pts.map((p) => P(2 * axis - p.x, p.y));

export function centroid(pts: Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
  }
  return P(x / pts.length, y / pts.length);
}

/**
 * Grows a closed polygon outward. `distances[i]` is the allowance for segment i (pts[i] → pts[i+1]).
 * Works for either winding; corners are mitred and the miter is capped so a sharp corner cannot spike.
 */
export function offsetPolygon(pts: Point[], distances: number[]): Point[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const outward = polygonArea(pts) > 0 ? 1 : -1; // y-down: clockwise has positive area, its outside normal is (dy, -dx)
  const normals = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return P((outward * (q.y - p.y)) / len, (outward * -(q.x - p.x)) / len);
  });
  return pts.map((p, i) => {
    const prev = (i + n - 1) % n;
    const d0 = distances[prev];
    const d1 = distances[i];
    const n0 = normals[prev];
    const n1 = normals[i];
    const cross = n0.x * n1.y - n0.y * n1.x;
    const dot = n0.x * n1.x + n0.y * n1.y;
    if (Math.abs(cross) < 1e-9 && dot > 0) return P(p.x + n1.x * d1, p.y + n1.y * d1);
    // Intersection of the two offset lines: solve p + n0*d0 + t*e0 = p + n1*d1 + s*e1.
    const e0 = P(-n0.y, n0.x);
    const bx = n1.x * d1 - n0.x * d0;
    const by = n1.y * d1 - n0.y * d0;
    const e1 = P(-n1.y, n1.x);
    const det = e0.x * -e1.y - -e1.x * e0.y;
    if (Math.abs(det) < 1e-9) return P(p.x + n1.x * d1, p.y + n1.y * d1);
    const t = (bx * -e1.y - -e1.x * by) / det;
    let mx = p.x + n0.x * d0 + t * e0.x;
    let my = p.y + n0.y * d0 + t * e0.y;
    const limit = Math.max(d0, d1, 0.001) * 3;
    const off = Math.hypot(mx - p.x, my - p.y);
    if (off > limit) {
      mx = p.x + ((mx - p.x) / off) * limit;
      my = p.y + ((my - p.y) / off) * limit;
    }
    return P(mx, my);
  });
}
