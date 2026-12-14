/**
 * Photo to CNC DXF: the photo stencil filter (used by index.ts for real photos; logos and AI stencils, which are
 * already black and white, keep the plain threshold in trace.ts).
 * Exports: gaussianBlur, looksLikePhoto, photoToMask, graphicToMask, subjectMask.
 *
 * A plain or adaptive threshold of a photo gives ragged blobs: shading noise turns into wobbly islands and the
 * features that make a face (eyes, glasses, lips, nostrils) break up. This is the XDoG approach (eXtended
 * Difference of Gaussians, Winnemoeller et al. 2012) that stencil and "photo to line art" tools use:
 *   1. light pre-blur (sensor noise and skin texture go, edges stay);
 *   2. S = (1 + p) * G(sigma) - p * G(k * sigma): the tone, with every edge sharpened so a dark line appears on
 *      the dark side of each contour (eyelids, glasses rims, the line between the lips);
 *   3. ink where S is darker than a tone level picked from the subject itself (a share of its pixels), so a dark
 *      photo and a bright one give the same balance of black and wood;
 *   4. supersampling: S is bilinearly enlarged x2 before the threshold, so outlines follow the smooth field at
 *      sub-pixel precision instead of the pixel staircase.
 * Contrast is evened out earlier (CLAHE in index.ts decodeGray), so a shadowed half of the face still has features.
 */
import { fillHoles, substantialInk, type Gray, type Mask } from './trace';
import { closeMask, dilateRound, orMask } from './raster';

// The pixel loops below take min / max / floor from these constants, not from `Math.` per pixel: under Jest's sandbox
// (vm context) a global lookup per pixel made one trace take ~30 s instead of ~2 s, which timed out the CI suites.
const { min: mn, max: mx, floor: fl } = Math;

function boxH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const inv = 1 / (r + r + 1);
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    let acc = 0;
    for (let k = -r - 1; k < r; k += 1) acc += src[row + mn(w - 1, mx(0, k))];
    for (let x = 0; x < w; x += 1) {
      acc += src[row + mn(w - 1, x + r)] - src[row + mx(0, x - r - 1)];
      dst[row + x] = acc * inv;
    }
  }
}

function boxV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const inv = 1 / (r + r + 1);
  for (let x = 0; x < w; x += 1) {
    let acc = 0;
    for (let k = -r - 1; k < r; k += 1) acc += src[mn(h - 1, mx(0, k)) * w + x];
    for (let y = 0; y < h; y += 1) {
      acc += src[mn(h - 1, y + r) * w + x] - src[mx(0, y - r - 1) * w + x];
      dst[y * w + x] = acc * inv;
    }
  }
}

/** Gaussian blur approximated by three box passes (Kovesi's box sizes); O(pixels) whatever the sigma. */
export function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const a = Float32Array.from(src);
  if (sigma < 0.3) return a;
  const n = 3;
  let wl = Math.floor(Math.sqrt((12 * sigma * sigma) / n + 1));
  if (wl % 2 === 0) wl -= 1;
  const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4));
  const b = new Float32Array(src.length);
  for (let i = 0; i < n; i += 1) {
    const r = ((i < m ? wl : wl + 2) - 1) / 2;
    if (r < 1) continue;
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
}

/**
 * A photo has a spread of mid tones; a logo, a scan of a drawing or an AI stencil is (almost) only black and white.
 * Counted on the normalised grey image: more than 12% of the pixels between dark and light means a photo.
 */
export function looksLikePhoto(gray: Gray): boolean {
  let mid = 0;
  for (const v of gray.data) if (v > 55 && v < 200) mid += 1;
  return mid / gray.data.length > 0.12;
}

/** Bilinear x2 enlargement of a field, thresholded: ink where the value is below `level`. */
function upsampleThreshold(s: Float32Array, w: number, h: number, level: number): Mask {
  const W = w * 2; const H = h * 2;
  const out = new Uint8Array(W * H);
  for (let Y = 0; Y < H; Y += 1) {
    const fy = mn(h - 1, mx(0, (Y + 0.5) / 2 - 0.5));
    const y0 = fl(fy); const y1 = mn(h - 1, y0 + 1); const ty = fy - y0;
    for (let X = 0; X < W; X += 1) {
      const fx = mn(w - 1, mx(0, (X + 0.5) / 2 - 0.5));
      const x0 = fl(fx); const x1 = mn(w - 1, x0 + 1); const tx = fx - x0;
      const v = (s[y0 * w + x0] * (1 - tx) + s[y0 * w + x1] * tx) * (1 - ty) + (s[y1 * w + x0] * (1 - tx) + s[y1 * w + x1] * tx) * ty;
      out[Y * W + X] = v < level ? 1 : 0;
    }
  }
  return { width: W, height: H, data: out };
}

/** The q-quantile of a sample. */
function quantile(values: Float32Array, q: number): number {
  if (!values.length) return 0.5;
  const a = Float32Array.from(values).sort();
  return a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1))))];
}

/**
 * The person on a white background (the studio whitens the background in the browser) -> a solid mask at twice the
 * resolution, for the outer CUT silhouette of a wood / acrylic portrait: everything that is not paper white, crumbs
 * dropped (every piece of at least 2% of the biggest stays), holes filled, the edge ironed. Returns null when the subject fills the picture (no background was
 * removed), so the caller falls back to the outline of the ink.
 */
export function subjectMask(gray: Gray, sigma = 2): Mask | null {
  const { width: w, height: h } = gray;
  const raw = new Uint8Array(w * h * 2 * 2);
  const W = w * 2;
  let subject = 0;
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    if (gray.data[y * w + x] >= 244) continue;
    subject += 1;
    const o = y * 2 * W + x * 2;
    raw[o] = raw[o + 1] = raw[o + W] = raw[o + W + 1] = 1;
  }
  if (subject / (w * h) > 0.9 || subject < 100) return null;
  const solid = fillHoles(substantialInk({ width: W, height: h * 2, data: raw }));
  return smoothMask(solid, Math.max(1, sigma * (Math.max(w, h) / 1000)));
}

/** Blur a 0/1 mask and threshold it at one half: bumps and pixel steps melt into smooth curves (curvature flow). */
function smoothMask(mask: Mask, sigma: number): Mask {
  const { width: w, height: h } = mask;
  const f = new Float32Array(w * h);
  for (let i = 0; i < f.length; i += 1) f[i] = mask.data[i];
  const b = gaussianBlur(f, w, h, sigma);
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i += 1) data[i] = b[i] >= 0.5 ? 1 : 0;
  return { width: w, height: h, data };
}

export interface PhotoStencilOptions {
  /** 0..10, the user's smoothing slider: how much skin texture and outline wobble is ironed out. */
  smoothing: number;
  /** The machine's narrowest feature, in pixels of the returned (x2) mask: fine lines are widened to it. */
  minLinePx: number;
}

/**
 * Photo (grey, contrast-equalised) -> ink mask at twice the resolution (see the header).
 * detail 1..10: feature scale (sigma), how much of the subject turns black, and how faint a line still counts.
 */
export function photoToMask(gray: Gray, detail: number, options: PhotoStencilOptions = { smoothing: 4, minLinePx: 4 }): Mask {
  const { width: w, height: h } = gray;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i += 1) g[i] = gray.data[i] / 255;
  // The working size grows with detail (index.ts workingSize), so sigma is in pixels of a ~1000 px picture.
  const unit = Math.max(w, h) / 1000;
  const sigma = (2.3 - detail * 0.15) * unit;
  const base = gaussianBlur(g, w, h, sigma * (0.6 + options.smoothing * 0.12));
  const g1 = gaussianBlur(base, w, h, sigma);
  const g2 = gaussianBlur(base, w, h, sigma * 1.6);
  const p = 6.5; // edge emphasis: strong enough for eyelids, weak enough that skin stays clean
  const s = new Float32Array(w * h);
  for (let i = 0; i < s.length; i += 1) s[i] = (1 + p) * g1[i] - p * g2[i];

  // The tone level comes from the subject: the near-white background (removed or studio) is left out.
  const step = Math.max(1, Math.floor((w * h) / 60000));
  const sample: number[] = [];
  for (let i = 0; i < s.length; i += step) if (g[i] < 0.93) sample.push(s[i]);
  const share = 0.3 + detail * 0.012; // 31% .. 42% of the subject becomes ink
  const tone = Math.min(0.55, Math.max(0.2, quantile(Float32Array.from(sample), share)));
  for (let i = 0; i < s.length; i += 1) s[i] -= tone;
  const toneMask = upsampleThreshold(s, w, h, 0);

  // Fine lines (glasses rims, eyelids, the lip line, the jaw): the dark side of a narrow Difference of Gaussians.
  // Their depth comes from the picture itself (the darkest few % of the subject's edge response, so sharp and soft
  // photos behave alike), never fainter than a floor, so the noise of a flat area draws nothing.
  const lineSigma = Math.max(1, (2.4 - detail * 0.12) * unit);
  const l1 = gaussianBlur(base, w, h, lineSigma);
  const l2 = gaussianBlur(base, w, h, lineSigma * 1.6);
  const dog = new Float32Array(w * h);
  for (let i = 0; i < dog.length; i += 1) dog[i] = l1[i] - l2[i];
  const edges: number[] = [];
  for (let i = 0; i < dog.length; i += step) if (g[i] < 0.93) edges.push(dog[i]);
  const depth = Math.min(-0.01, quantile(Float32Array.from(edges), 0.03 + detail * 0.004));
  // Hysteresis (as in Canny): a faint stretch counts when it continues a clear line, so a glasses rim or an eyelid
  // stays one line instead of breaking into dashes; faint marks on their own (skin texture) do not.
  const weak = depth * 0.45;
  const keep = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let i = 0; i < dog.length; i += 1) if (dog[i] < depth) { keep[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w; const y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const xx = x + dx; const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (!keep[j] && dog[j] < weak) { keep[j] = 1; stack.push(j); }
    }
  }
  for (let i = 0; i < dog.length; i += 1) dog[i] = keep[i] ? dog[i] - weak : Math.max(1e-3, dog[i] - weak);
  // The line is closed over tiny gaps and widened to what the machine can cut.
  const lineMask = dilateRound(closeMask(upsampleThreshold(dog, w, h, 0), Math.max(1, Math.round(2 * unit))), Math.max(0, options.minLinePx / 2 - 1));

  // Last, the outlines are ironed: pixel steps and the bumps of skin texture become smooth curves.
  return smoothMask(orMask(toneMask, lineMask), Math.max(1, (1.6 + options.smoothing * 0.3) * unit));
}

/**
 * Logo / black-and-white graphic / AI stencil -> ink mask at twice the resolution: one global (Otsu) level on a
 * lightly blurred picture, supersampled like photoToMask, so straight edges and curves come out clean. A local
 * (adaptive) threshold would hollow out large black areas of a logo.
 */
export function graphicToMask(gray: Gray, level: number): Mask {
  const { width: w, height: h } = gray;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i += 1) g[i] = gray.data[i];
  return upsampleThreshold(gaussianBlur(g, w, h, Math.max(0.6, Math.max(w, h) / 1400)), w, h, level);
}
