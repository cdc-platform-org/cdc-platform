/**
 * Photo to CNC DXF: polygon helpers (no image or file code here).
 * Exports: signedArea, perimeter, bbox, pointInPolygon, smoothClosed, simplifyOpen, simplifyClosed,
 * resampleClosed, nearestOnClosed, arcAt, carveGaps, polylineLength.
 * Closed polygons are arrays of points WITHOUT a repeated first point.
 */
import type { Pt } from './types';

export function signedArea(poly: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export function perimeter(poly: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) sum += Math.hypot(poly[(i + 1) % poly.length][0] - poly[i][0], poly[(i + 1) % poly.length][1] - poly[i][1]);
  return sum;
}

export function polylineLength(points: Pt[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) sum += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return sum;
}

export function bbox(poly: Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of poly) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  return { minX, minY, maxX, maxY };
}

/** Bounding box of a whole drawing including the (0,0)-(width,height) picture rectangle. */
export function drawingExtents(paths: Array<{ points: Pt[] }>, width: number, height: number): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = 0; let minY = 0; let maxX = width; let maxY = height;
  for (const path of paths) for (const [x, y] of path.points) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  return { minX, minY, maxX, maxY };
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Moving average over the closed loop ([.25 .5 .25] per pass): turns a pixel staircase into a curve. */
export function smoothClosed(poly: Pt[], passes: number): Pt[] {
  let current = poly;
  for (let pass = 0; pass < passes && current.length >= 4; pass += 1) {
    const n = current.length;
    current = current.map((p, i) => {
      const a = current[(i + n - 1) % n];
      const b = current[(i + 1) % n];
      return [0.25 * a[0] + 0.5 * p[0] + 0.25 * b[0], 0.25 * a[1] + 0.5 * p[1] + 0.25 * b[1]] as Pt;
    });
  }
  return current;
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Ramer-Douglas-Peucker on an open polyline (iterative, so a long contour cannot overflow the stack). */
export function simplifyOpen(points: Pt[], epsilon: number): Pt[] {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1; keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    let worst = -1; let at = -1;
    for (let i = lo + 1; i < hi; i += 1) {
      const d = distToSegment(points[i], points[lo], points[hi]);
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > epsilon && at > 0) { keep[at] = 1; stack.push([lo, at], [at, hi]); }
  }
  return points.filter((_, i) => keep[i]);
}

/** Simplifies a closed loop: split at the two points that are farthest apart, simplify both halves. */
export function simplifyClosed(poly: Pt[], epsilon: number): Pt[] {
  if (poly.length < 5) return poly.slice();
  let far = 0; let best = -1;
  for (let i = 1; i < poly.length; i += 1) {
    const d = (poly[i][0] - poly[0][0]) ** 2 + (poly[i][1] - poly[0][1]) ** 2;
    if (d > best) { best = d; far = i; }
  }
  const first = simplifyOpen(poly.slice(0, far + 1), epsilon);
  const second = simplifyOpen([...poly.slice(far), poly[0]], epsilon);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/** Evenly spaced points (at most `step` apart) along a closed loop. */
export function resampleClosed(poly: Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const parts = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < parts; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
  }
  return out;
}

/** Arc length (from vertex 0) of every vertex of a closed loop, plus the total. */
function arcs(poly: Pt[]): { at: number[]; total: number } {
  const at = [0];
  for (let i = 1; i <= poly.length; i += 1) at.push(at[i - 1] + Math.hypot(poly[i % poly.length][0] - poly[i - 1][0], poly[i % poly.length][1] - poly[i - 1][1]));
  return { at, total: at[poly.length] };
}

/** The point at arc position `s` along a closed loop. */
export function arcAt(poly: Pt[], s: number): Pt {
  const { at, total } = arcs(poly);
  const pos = ((s % total) + total) % total;
  let i = 0;
  while (i < poly.length - 1 && at[i + 1] < pos) i += 1;
  const a = poly[i];
  const b = poly[(i + 1) % poly.length];
  const seg = at[i + 1] - at[i] || 1;
  const t = (pos - at[i]) / seg;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Arc position of the point on the closed loop nearest to `p`. */
export function nearestOnClosed(poly: Pt[], p: Pt): { arc: number; distance: number } {
  const { at } = arcs(poly);
  let best = Infinity; let bestArc = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
    const d = Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    if (d < best) { best = d; bestArc = at[i] + t * (at[i + 1] - at[i]); }
  }
  return { arc: bestArc, distance: best };
}

/**
 * Removes `width` mm of the closed loop around each arc centre and returns the remaining open pieces
 * (the loop is resampled finely first so the gaps are cut where asked). A loop with no gap comes back whole.
 */
export function carveGaps(poly: Pt[], centres: number[], width: number, fineStep = Math.max(0.15, width / 6)): Pt[][] {
  if (centres.length === 0) return [];
  const fine = resampleClosed(poly, fineStep);
  const { at, total } = arcs(fine);
  const half = width / 2;
  const inGap = (s: number) => centres.some((c) => {
    const d = Math.abs(((s - c) % total + total) % total);
    return Math.min(d, total - d) < half;
  });
  const removed = fine.map((_, i) => inGap(at[i]));
  if (removed.every(Boolean)) return [];
  const start = removed.findIndex(Boolean);
  if (start < 0) return [fine];
  const pieces: Pt[][] = [];
  let current: Pt[] = [];
  for (let k = 1; k <= fine.length; k += 1) {
    const i = (start + k) % fine.length;
    if (removed[i]) {
      if (current.length > 1) pieces.push(current);
      current = [];
    } else {
      current.push(fine[i]);
    }
  }
  if (current.length > 1) pieces.push(current);
  return pieces;
}

/**
 * Turns an RDP-simplified loop back into a smooth curve, the way a vector illustrator would draw it: through every
 * vertex runs a cubic Hermite curve whose tangents follow the neighbouring points (centripetal-style, scaled by the
 * segment), sampled so no chord strays more than `chordTol` from the curve. Sharp corners (a turn above
 * `cornerDeg`) stay crisp and straight runs stay single segments, so the node count only grows where it buys
 * smoothness. Without this, a zoomed-in DXF shows the polygon facets of the simplification.
 */
export function curveClosed(poly: Pt[], chordTol: number, cornerDeg = 50): Pt[] {
  const n = poly.length;
  if (n < 4) return poly.slice();
  const cosCorner = Math.cos((cornerDeg * Math.PI) / 180);
  const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
  const len = (v: Pt) => Math.hypot(v[0], v[1]);
  const unit = (v: Pt): Pt => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };
  // Per vertex: the incoming and outgoing tangent (equal at a smooth vertex, the segments themselves at a corner).
  const tIn: Pt[] = []; const tOut: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = poly[(i + n - 1) % n]; const p = poly[i]; const next = poly[(i + 1) % n];
    const a = unit(sub(p, prev)); const b = unit(sub(next, p));
    if (a[0] * b[0] + a[1] * b[1] < cosCorner) { tIn.push(a); tOut.push(b); continue; }
    // Weighted by the opposite segment, so a short segment next to a long one does not overshoot.
    const la = len(sub(p, prev)); const lb = len(sub(next, p));
    const t = unit([a[0] * lb + b[0] * la, a[1] * lb + b[1] * la]);
    tIn.push(t); tOut.push(t);
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = poly[i]; const p1 = poly[(i + 1) % n];
    const chord = sub(p1, p0); const L = len(chord);
    out.push(p0);
    if (L === 0) continue;
    const c = unit(chord);
    const m0 = tOut[i]; const m1 = tIn[(i + 1) % n];
    // How far the ends turn away from the chord; nearly straight -> one segment.
    const turn = Math.acos(Math.min(1, Math.max(-1, m0[0] * c[0] + m0[1] * c[1]))) + Math.acos(Math.min(1, Math.max(-1, m1[0] * c[0] + m1[1] * c[1])));
    if (turn < 0.035) continue;
    // Sagitta of an arc with chord L turning by `turn` is ~L*turn/8; split until each piece is within tolerance.
    const steps = Math.min(32, Math.ceil(Math.sqrt((L * turn) / (8 * chordTol))));
    for (let k = 1; k < steps; k += 1) {
      const s = k / steps; const s2 = s * s; const s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1; const h10 = s3 - 2 * s2 + s; const h01 = -2 * s3 + 3 * s2; const h11 = s3 - s2;
      out.push([
        h00 * p0[0] + h10 * L * m0[0] + h01 * p1[0] + h11 * L * m1[0],
        h00 * p0[1] + h10 * L * m0[1] + h01 * p1[1] + h11 * L * m1[1],
      ]);
    }
  }
  return out;
}
