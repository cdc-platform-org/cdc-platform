/**
 * CNC studio: vector shapes -> pixel masks, so typed text and freehand drawings run through the same tracing,
 * welding, bridging and offset steps as a photo (trace.ts / layout.ts).
 * Exports: newMask, fillPolygons, paintCapsules, closeMask, orMask, dilateRound.
 * Coordinates are in pixels with y pointing down; a pixel is ink when its centre is inside the shape.
 * The masks are fine (~0.05 mm per pixel), so the round trip costs no visible precision on the machine.
 */
import type { Mask } from './trace';
import { dilateMask } from './trace';
import type { Pt } from './types';

export function newMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) };
}

interface Edge { yMin: number; yMax: number; x0: number; y0: number; slope: number; dir: number }

/**
 * Fills closed polygons with the NONZERO rule (how fonts and SVG define a glyph's inside: a counter wound the
 * other way is a hole, overlapping letters are united). value 1 paints ink, 0 erases.
 */
export function fillPolygons(mask: Mask, polygons: Pt[][], value: 0 | 1 = 1): void {
  const edges: Edge[] = [];
  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i += 1) {
      const [xa, ya] = poly[i];
      const [xb, yb] = poly[(i + 1) % poly.length];
      if (ya === yb) continue;
      const dir = yb > ya ? 1 : -1;
      const [x0, y0, y1] = ya < yb ? [xa, ya, yb] : [xb, yb, ya];
      edges.push({ yMin: y0, yMax: y1, x0, y0, slope: (xb - xa) / (yb - ya), dir });
    }
  }
  if (edges.length === 0) return;
  edges.sort((a, b) => a.yMin - b.yMin);
  const { width: w, height: h, data } = mask;
  let next = 0;
  let active: Edge[] = [];
  const startRow = Math.max(0, Math.floor(edges[0].yMin - 0.5));
  for (let row = startRow; row < h; row += 1) {
    const y = row + 0.5; // sample at the pixel centre
    while (next < edges.length && edges[next].yMin <= y) active.push(edges[next++]);
    active = active.filter((e) => e.yMax > y);
    if (active.length === 0) {
      if (next >= edges.length) break;
      continue;
    }
    const hits = active.filter((e) => e.yMin <= y).map((e) => ({ x: e.x0 + (y - e.y0) * e.slope, dir: e.dir })).sort((a, b) => a.x - b.x);
    let winding = 0;
    for (let k = 0; k < hits.length - 1; k += 1) {
      winding += hits[k].dir;
      if (winding === 0) continue;
      // Pixels whose centre lies between the two crossings.
      const from = Math.max(0, Math.ceil(hits[k].x - 0.5));
      const to = Math.min(w - 1, Math.floor(hits[k + 1].x - 0.5));
      if (to >= from) data.fill(value, row * w + from, row * w + to + 1);
    }
  }
}

/** Paints round-capped strokes (a polyline of the given radius); value 0 erases (the drawing board's eraser). */
export function paintCapsules(mask: Mask, points: Pt[], radius: number, value: 0 | 1 = 1): void {
  const { width: w, height: h, data } = mask;
  const r = Math.max(0.5, radius);
  const r2 = r * r;
  const segs = points.length === 1 ? [[points[0], points[0]]] : points.slice(1).map((p, i) => [points[i], p]);
  for (const [[ax, ay], [bx, by]] of segs) {
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)); const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)); const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r));
    const dx = bx - ax; const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    for (let y = y0; y <= y1; y += 1) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x += 1) {
        const px = x + 0.5;
        const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        const ex = px - (ax + t * dx); const ey = py - (ay + t * dy);
        if (ex * ex + ey * ey <= r2) data[y * w + x] = value;
      }
    }
  }
}

function invert(mask: Mask): Mask {
  const data = new Uint8Array(mask.data.length);
  for (let i = 0; i < data.length; i += 1) data[i] = mask.data[i] ? 0 : 1;
  return { width: mask.width, height: mask.height, data };
}

/**
 * Morphological closing (grow, then shrink by the same radius): shapes closer than ~2 x radius are joined, the
 * outline elsewhere stays where it was. This is the Auto-Weld of script lettering. The mask needs a blank margin
 * wider than `radius`, which the studio's canvases have.
 */
export function closeMask(mask: Mask, radius: number): Mask {
  if (radius < 1) return mask;
  const grown = dilateMask(mask, radius);
  return invert(dilateMask(invert(grown), radius));
}

/** a OR b (same size). */
export function orMask(a: Mask, b: Mask): Mask {
  const data = new Uint8Array(a.data.length);
  for (let i = 0; i < data.length; i += 1) data[i] = a.data[i] | b.data[i];
  return { width: a.width, height: a.height, data };
}

/** 1-D squared distance transform (Felzenszwalb & Huttenlocher) of f into d. */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q += 1) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k -= 1; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k += 1; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/**
 * Grows the ink by a ROUND radius (Euclidean distance transform), so a backing plate has round corners and an
 * even width all around; trace.ts dilateMask uses a square, which is fine for photos but leaves steps on plates.
 */
export function dilateRound(mask: Mask, radius: number): Mask {
  const { width: w, height: h } = mask;
  const INF = 1e20;
  const grid = new Float64Array(w * h);
  for (let i = 0; i < grid.length; i += 1) grid[i] = mask.data[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float64Array(n); const d = new Float64Array(n); const v = new Int32Array(n); const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x += 1) {
    for (let y = 0; y < h; y += 1) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y += 1) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) f[x] = grid[y * w + x];
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x += 1) grid[y * w + x] = d[x];
  }
  const r2 = radius * radius;
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i += 1) data[i] = grid[i] <= r2 ? 1 : 0;
  return { width: w, height: h, data };
}
