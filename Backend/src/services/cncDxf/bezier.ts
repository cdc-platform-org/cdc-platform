/**
 * Photo to CNC DXF: least-squares cubic Bezier fitting (Schneider, "An Algorithm for Automatically Fitting Digitized
 * Curves", Graphics Gems I) with a curvature-adaptive flattening back to a polyline.
 * Exports: fitPolyline.
 *
 * Why fit and then flatten: a dense traced line (one point per pixel) becomes a few Bezier pieces that follow it
 * within `tol`, and those are written as short chords only where the curve bends. The file stays plain POLYLINE /
 * LWPOLYLINE, which every laser and CNC program reads; raw SPLINE entities are avoided on purpose because RDWorks and
 * older controllers choke on them. Sharp corners (a turn above `cornerDeg`) split the line so they stay crisp.
 */
import type { Pt } from './types';

type V = Pt;
interface Bezier { p: [V, V, V, V] }

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];
const len = (a: V) => Math.hypot(a[0], a[1]);
const unit = (a: V): V => { const l = len(a); return l === 0 ? [0, 0] : [a[0] / l, a[1] / l]; };

function at(b: Bezier, t: number): V {
  const m = 1 - t;
  const [p0, p1, p2, p3] = b.p;
  const a = m * m * m; const bb = 3 * m * m * t; const c = 3 * m * t * t; const d = t * t * t;
  return [a * p0[0] + bb * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + bb * p1[1] + c * p2[1] + d * p3[1]];
}

function derivative(b: Bezier, t: number, order: 1 | 2): V {
  const [p0, p1, p2, p3] = b.p;
  const m = 1 - t;
  if (order === 1) return add(add(mul(sub(p1, p0), 3 * m * m), mul(sub(p2, p1), 6 * m * t)), mul(sub(p3, p2), 3 * t * t));
  return add(mul(add(sub(p2, mul(p1, 2)), p0), 6 * m), mul(add(sub(p3, mul(p2, 2)), p1), 6 * t));
}

function chordParams(d: Pt[], first: number, last: number): number[] {
  const u = [0];
  for (let i = first + 1; i <= last; i += 1) u.push(u[u.length - 1] + len(sub(d[i], d[i - 1])));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

function generate(d: Pt[], first: number, last: number, u: number[], t1: V, t2: V): Bezier {
  const p0 = d[first]; const p3 = d[last];
  let c00 = 0; let c01 = 0; let c11 = 0; let x0 = 0; let x1 = 0;
  for (let i = 0; i <= last - first; i += 1) {
    const t = u[i]; const m = 1 - t;
    const b1 = 3 * t * m * m; const b2 = 3 * t * t * m;
    const a1 = mul(t1, b1); const a2 = mul(t2, b2);
    c00 += dot(a1, a1); c01 += dot(a1, a2); c11 += dot(a2, a2);
    const tmp = sub(d[first + i], add(mul(p0, m * m * (m + 3 * t)), mul(p3, t * t * (t + 3 * m))));
    x0 += dot(a1, tmp); x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  const alpha1 = Math.abs(det) < 1e-12 ? 0 : (x0 * c11 - x1 * c01) / det;
  const alpha2 = Math.abs(det) < 1e-12 ? 0 : (c00 * x1 - c01 * x0) / det;
  const seg = len(sub(p3, p0));
  const eps = 1e-6 * seg;
  // A negative or tiny handle makes loops; fall back to the one-third rule.
  if (alpha1 < eps || alpha2 < eps) return { p: [p0, add(p0, mul(t1, seg / 3)), add(p3, mul(t2, seg / 3)), p3] };
  return { p: [p0, add(p0, mul(t1, alpha1)), add(p3, mul(t2, alpha2)), p3] };
}

function maxError(d: Pt[], first: number, last: number, b: Bezier, u: number[]): { err: number; at: number } {
  let worst = 0; let split = Math.floor((last - first + 1) / 2);
  for (let i = 1; i < last - first; i += 1) {
    const e = len(sub(at(b, u[i]), d[first + i]));
    if (e >= worst) { worst = e; split = first + i; }
  }
  return { err: worst, at: split };
}

function reparam(d: Pt[], first: number, last: number, u: number[], b: Bezier): number[] {
  return u.map((t, i) => {
    const diff = sub(at(b, t), d[first + i]);
    const d1 = derivative(b, t, 1); const d2 = derivative(b, t, 2);
    const den = dot(d1, d1) + dot(diff, d2);
    return Math.abs(den) < 1e-12 ? t : Math.min(1, Math.max(0, t - dot(diff, d1) / den));
  });
}

function fitCubic(d: Pt[], first: number, last: number, t1: V, t2: V, tol: number, out: Bezier[]): void {
  if (last - first === 1) {
    const dist = len(sub(d[last], d[first])) / 3;
    out.push({ p: [d[first], add(d[first], mul(t1, dist)), add(d[last], mul(t2, dist)), d[last]] });
    return;
  }
  let u = chordParams(d, first, last);
  let bez = generate(d, first, last, u, t1, t2);
  let { err, at: split } = maxError(d, first, last, bez, u);
  if (err < tol) { out.push(bez); return; }
  if (err < tol * 4) {
    for (let k = 0; k < 4; k += 1) {
      u = reparam(d, first, last, u, bez);
      bez = generate(d, first, last, u, t1, t2);
      ({ err, at: split } = maxError(d, first, last, bez, u));
      if (err < tol) { out.push(bez); return; }
    }
  }
  const centre = unit(sub(d[split - 1], d[split + 1]));
  fitCubic(d, first, split, t1, centre, tol, out);
  fitCubic(d, split, last, mul(centre, -1), t2, tol, out);
}

/** Subdivides until the control points are within `tol` of the chord, so straight stretches stay one segment. */
function flatten(b: Bezier, tol: number, out: Pt[], depth = 0): void {
  const [p0, p1, p2, p3] = b.p;
  const chord = sub(p3, p0); const L = len(chord);
  const off = (p: V) => (L < 1e-9 ? len(sub(p, p0)) : Math.abs(chord[0] * (p[1] - p0[1]) - chord[1] * (p[0] - p0[0])) / L);
  if (depth >= 10 || Math.max(off(p1), off(p2)) <= tol) { out.push(p3); return; }
  const m01 = mul(add(p0, p1), 0.5); const m12 = mul(add(p1, p2), 0.5); const m23 = mul(add(p2, p3), 0.5);
  const a = mul(add(m01, m12), 0.5); const c = mul(add(m12, m23), 0.5); const mid = mul(add(a, c), 0.5);
  flatten({ p: [p0, m01, a, mid] }, tol, out, depth + 1);
  flatten({ p: [mid, c, m23, p3] }, tol, out, depth + 1);
}

/** Indices (inside the run) where the line turns by more than `cornerDeg` over a short window. */
function corners(pts: Pt[], closed: boolean, cornerDeg: number): number[] {
  const n = pts.length; const k = 3;
  const cosLimit = Math.cos((cornerDeg * Math.PI) / 180);
  const get = (i: number) => (closed ? pts[((i % n) + n) % n] : pts[Math.min(n - 1, Math.max(0, i))]);
  const turn: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = unit(sub(get(i), get(i - k))); const b = unit(sub(get(i + k), get(i)));
    turn.push(dot(a, b));
  }
  const found: number[] = [];
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i += 1) {
    if (turn[i] >= cosLimit) continue;
    const prev = turn[(i + n - 1) % n]; const next = turn[(i + 1) % n];
    if (turn[i] <= prev && turn[i] <= next) found.push(i); // the sharpest point of the bend only
  }
  return found;
}

function fitRun(run: Pt[], tol: number, t1?: V, t2?: V): Pt[] {
  if (run.length < 3) return run.slice();
  const beziers: Bezier[] = [];
  const last = run.length - 1;
  fitCubic(run, 0, last, t1 ?? unit(sub(run[1], run[0])), t2 ?? unit(sub(run[last - 1], run[last])), tol, beziers);
  const out: Pt[] = [run[0]];
  for (const b of beziers) flatten(b, tol, out);
  return out;
}

/**
 * Fits `points` (dense, e.g. one per pixel) with cubic Beziers within `tol` and returns the flattened polyline.
 * Closed input is a ring without a repeated end point, and comes back the same way.
 */
export function fitPolyline(points: Pt[], tol: number, closed: boolean, cornerDeg = 50): Pt[] {
  const dedup = points.filter((p, i) => i === 0 || len(sub(p, points[i - 1])) > 1e-9);
  const n = dedup.length;
  if (n < 4) return dedup;
  const cuts = corners(dedup, closed, cornerDeg);
  if (!closed) {
    const bounds = [0, ...cuts, n - 1];
    const out: Pt[] = [];
    for (let s = 0; s + 1 < bounds.length; s += 1) {
      const piece = fitRun(dedup.slice(bounds[s], bounds[s + 1] + 1), tol);
      out.push(...(s === 0 ? piece : piece.slice(1)));
    }
    return out;
  }
  if (cuts.length === 0) {
    // A smooth ring: start anywhere, and share the tangent at the seam so there is no kink there.
    const ring = [...dedup, dedup[0]];
    const t = unit(sub(dedup[1], dedup[n - 1]));
    return fitRun(ring, tol, t, mul(t, -1)).slice(0, -1);
  }
  const start = cuts[0];
  const rot = [...dedup.slice(start), ...dedup.slice(0, start), dedup[start]];
  const at0 = cuts.map((c) => (c - start + n) % n);
  const bounds = [0, ...at0.slice(1), n];
  const out: Pt[] = [];
  for (let s = 0; s + 1 < bounds.length; s += 1) {
    const piece = fitRun(rot.slice(bounds[s], bounds[s + 1] + 1), tol);
    out.push(...(s === 0 ? piece : piece.slice(1)));
  }
  return out.slice(0, -1);
}
