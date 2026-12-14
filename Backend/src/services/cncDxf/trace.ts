/**
 * Photo to CNC DXF: from a grey photo to closed outlines.
 * Exports: Gray, Mask, Loop, otsu, grayToMask, cleanMask, substantialInk, dilateMask, downsampleMask, padMask, fillHoles, traceLoops, groupLoops,
 * silhouetteLoop (the outer edge of all ink grown by a radius: offset contours and backing plates).
 *
 * Pipeline: adaptive threshold (a pixel is "ink" when it is clearly darker than its neighbourhood, or very dark)
 * -> drop specks and tiny holes -> trace every boundary between ink and paper as a closed loop on the pixel
 * lattice (ink on the right, so outer loops have positive area and holes negative) -> group holes under their outer loop.
 * No third-party tracer: a few hundred lines are easier to test and keep free of native add-ons.
 */
import type { Pt } from './types';
import { pointInPolygon, signedArea } from './geometry';

export interface Gray { width: number; height: number; data: Uint8Array }
export interface Mask { width: number; height: number; data: Uint8Array }
export interface Loop { points: Pt[]; area: number }

/** Otsu's global threshold of a grey histogram. */
export function otsu(data: Uint8Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of data) hist[v] += 1;
  const total = data.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i += 1) sumAll += i * hist[i];
  let sumB = 0; let wB = 0; let best = 0; let threshold = 128;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const between = wB * wF * (sumB / wB - (sumAll - sumB) / wF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

/** Ink = clearly darker than the local average (window ~1/12 of the picture), or very dark anywhere. */
export function grayToMask(gray: Gray, detail: number): Mask {
  const { width: w, height: h, data } = gray;
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += data[y * w + x];
      integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.min(w, h) / 12));
  const margin = 4 + (10 - detail) * 1.4; // finer detail = a smaller darkness margin
  const veryDark = otsu(data) * 0.55;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const y0 = Math.max(0, y - r); const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x += 1) {
      const x0 = Math.max(0, x - r); const x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const v = data[y * w + x];
      out[y * w + x] = v < mean - margin || v < veryDark ? 1 : 0;
    }
  }
  return { width: w, height: h, data: out };
}

/** Labels 4-connected regions of `target` and calls `visit(pixels, touchesBorder)` for each. */
function eachRegion(mask: Mask, target: number, visit: (pixels: number[], touchesBorder: boolean) => void): void {
  const { width: w, height: h, data } = mask;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < w * h; start += 1) {
    if (data[start] !== target || seen[start]) continue;
    const pixels: number[] = [];
    let border = false;
    stack.push(start); seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      pixels.push(p);
      const x = p % w; const y = (p - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      if (x > 0 && data[p - 1] === target && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && data[p + 1] === target && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && data[p - w] === target && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && data[p + w] === target && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
    visit(pixels, border);
  }
}

/**
 * Drops ink specks smaller than `minInk` pixels (the dust filter) and fills paper holes (not touching the border)
 * smaller than `minHole`. `stats.specks` counts the dropped specks.
 */
export function cleanMask(mask: Mask, minInk: number, minHole: number, stats?: { specks: number }): Mask {
  const data = Uint8Array.from(mask.data);
  const cleaned: Mask = { width: mask.width, height: mask.height, data };
  eachRegion(cleaned, 1, (pixels) => {
    if (pixels.length >= minInk) return;
    for (const p of pixels) data[p] = 0;
    if (stats) stats.specks += 1;
  });
  eachRegion(cleaned, 0, (pixels, border) => { if (!border && pixels.length < minHole) for (const p of pixels) data[p] = 1; });
  return cleaned;
}

/**
 * Keeps the connected ink regions that matter and drops crumbs: a region stays when it is at least `minShare` of the
 * biggest one. Only the biggest would lose the shoulders of a portrait whose neck was cut out by the background removal
 * (a thin white gap), so the silhouette would stop at the chin; crumbs of leftover background are far below 2%.
 */
export function substantialInk(mask: Mask, minShare = 0.02): Mask {
  const regions: number[][] = [];
  eachRegion(mask, 1, (pixels) => { regions.push(pixels); });
  const biggest = regions.reduce((n, r) => Math.max(n, r.length), 0);
  const data = new Uint8Array(mask.data.length);
  for (const region of regions) if (region.length >= biggest * minShare) for (const p of region) data[p] = 1;
  return { width: mask.width, height: mask.height, data };
}

/** Fills every paper hole that does not touch the border (the solid silhouette of the ink). */
export function fillHoles(mask: Mask): Mask {
  const data = Uint8Array.from(mask.data);
  eachRegion({ ...mask, data }, 0, (pixels, border) => { if (!border) for (const p of pixels) data[p] = 1; });
  return { width: mask.width, height: mask.height, data };
}

/** Shrinks a mask by an integer factor; a cell is ink when any of its pixels is (keeps thin strokes). */
export function downsampleMask(mask: Mask, factor: number): Mask {
  if (factor <= 1) return mask;
  const w = Math.ceil(mask.width / factor); const h = Math.ceil(mask.height / factor);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < mask.height; y += 1) for (let x = 0; x < mask.width; x += 1) {
    if (mask.data[y * mask.width + x]) data[Math.floor(y / factor) * w + Math.floor(x / factor)] = 1;
  }
  return { width: w, height: h, data };
}

/** Adds `pad` empty pixels on every side, so a dilation can grow past the picture's edge. */
export function padMask(mask: Mask, pad: number): Mask {
  const w = mask.width + pad * 2; const h = mask.height + pad * 2;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < mask.height; y += 1) data.set(mask.data.subarray(y * mask.width, (y + 1) * mask.width), (y + pad) * w + pad);
  return { width: w, height: h, data };
}

/** Grows the ink by `radius` pixels (square structuring element, separable). */
export function dilateMask(mask: Mask, radius: number): Mask {
  const { width: w, height: h } = mask;
  const pass = (src: Uint8Array, horizontal: boolean) => {
    const dst = new Uint8Array(w * h);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
      let on = 0;
      for (let k = -radius; k <= radius && !on; k += 1) {
        const xx = horizontal ? x + k : x; const yy = horizontal ? y : y + k;
        if (xx >= 0 && xx < w && yy >= 0 && yy < h && src[yy * w + xx]) on = 1;
      }
      dst[y * w + x] = on;
    }
    return dst;
  };
  return { width: w, height: h, data: pass(pass(mask.data, true), false) };
}

/**
 * Every ink/paper boundary as a closed loop of lattice points. A pixel edge is emitted with the ink on its
 * right; at a corner where two ink pixels only touch diagonally the walk turns right, so they stay separate shapes.
 */
export function traceLoops(mask: Mask): Loop[] {
  const { width: w, height: h, data } = mask;
  const stride = w + 1;
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[y * w + x] === 1;
  // edges[start vertex] = list of [end vertex]; directions: 0 right, 1 down, 2 left, 3 up
  const out = new Map<number, number[]>();
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const key = y0 * stride + x0;
    const list = out.get(key);
    if (list) list.push(y1 * stride + x1); else out.set(key, [y1 * stride + x1]);
  };
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    if (!ink(x, y)) continue;
    if (!ink(x, y - 1)) add(x, y, x + 1, y); // top, heading right
    if (!ink(x + 1, y)) add(x + 1, y, x + 1, y + 1); // right, heading down
    if (!ink(x, y + 1)) add(x + 1, y + 1, x, y + 1); // bottom, heading left
    if (!ink(x - 1, y)) add(x, y + 1, x, y); // left, heading up
  }
  const heading = (a: number, b: number) => {
    const dx = (b % stride) - (a % stride); const dy = Math.floor(b / stride) - Math.floor(a / stride);
    return dx > 0 ? 0 : dy > 0 ? 1 : dx < 0 ? 2 : 3;
  };
  const loops: Loop[] = [];
  for (const [startKey] of out) {
    while ((out.get(startKey)?.length ?? 0) > 0) {
      const ring: Pt[] = [];
      let from = startKey;
      let to = out.get(from)!.pop()!;
      ring.push([from % stride, Math.floor(from / stride)]);
      let guard = 0;
      while (to !== startKey && guard < 50_000_000) {
        guard += 1;
        ring.push([to % stride, Math.floor(to / stride)]);
        const options = out.get(to);
        if (!options || options.length === 0) break; // cannot happen on a closed boundary; stop instead of looping
        let pick = 0;
        if (options.length > 1) {
          const dir = heading(from, to);
          const rightTurn = (dir + 1) % 4;
          const i = options.findIndex((o) => heading(to, o) === rightTurn);
          pick = i >= 0 ? i : 0;
        }
        const next = options.splice(pick, 1)[0];
        from = to; to = next;
      }
      if (ring.length >= 4) loops.push({ points: ring, area: signedArea(ring) });
    }
  }
  return loops;
}

export interface LoopGroup { outer: Loop; holes: Loop[] }

/** Holes (negative area) go under the smallest outer loop (positive area) that contains them. */
export function groupLoops(loops: Loop[]): LoopGroup[] {
  const outers = loops.filter((l) => l.area > 0).sort((a, b) => a.area - b.area);
  const groups = outers.map((outer) => ({ outer, holes: [] as Loop[] }));
  for (const hole of loops.filter((l) => l.area < 0)) {
    // The middle of the hole's first edge lies strictly inside the ink region that surrounds the hole.
    const probe: Pt = [(hole.points[0][0] + hole.points[1][0]) / 2, (hole.points[0][1] + hole.points[1][1]) / 2];
    const parent = groups.find((g) => g.outer.area > -hole.area && pointInPolygon(probe, g.outer.points));
    if (parent) parent.holes.push(hole);
  }
  return groups;
}

/** Largest dilation radius (in working pixels) ever run: bigger offsets dilate a coarser copy of the mask. */
const MAX_DILATE_PX = 24;

/**
 * The outer edge of the whole subject grown by `radiusPx`: dilate the ink, fill it in, take the biggest outline.
 * The mask is padded first, so the outline also grows past the picture's edge (shoulders running off the photo),
 * and a big radius works on a downsampled copy, so the work stays bounded whatever offset and width are asked.
 */
export function silhouetteLoop(mask: Mask, radiusPx: number): Loop | null {
  const factor = Math.max(1, Math.ceil(radiusPx / MAX_DILATE_PX));
  const radius = Math.max(1, Math.round(radiusPx / factor));
  const pad = radius + 1;
  const solid = fillHoles(dilateMask(padMask(downsampleMask(mask, factor), pad), radius));
  const loop = traceLoops(solid).filter((l) => l.area > 0).sort((a, b) => b.area - a.area)[0];
  if (!loop) return null;
  return { area: loop.area * factor * factor, points: loop.points.map(([x, y]) => [(x - pad) * factor, (y - pad) * factor]) };
}
