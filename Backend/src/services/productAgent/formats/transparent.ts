/**
 * Product agent — transparent PNGs from art generated on a plain background.
 * Exports: removePlainBackground, placeOnCanvas, alphaStats, touchesEdge.
 *
 * The image model draws the design on a flat, light background; we flood-
 * fill that background from the borders (so light areas INSIDE the design
 * stay opaque), make it transparent and soften the 1–2 px edge so the cut
 * does not look jagged on a dark shirt. Pure sharp + typed arrays, no
 * extra service.
 */
import sharp from 'sharp';

export interface RemoveOptions {
  // Colour distance (0–441) still counted as background.
  tolerance?: number;
  // Width of the soft edge in px.
  feather?: number;
}

export async function removePlainBackground(input: Buffer, opts: RemoveOptions = {}): Promise<Buffer> {
  const tol = opts.tolerance ?? 38;
  const feather = opts.feather ?? 1.2;
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const at = (i: number) => i * 4;
  // Background colour = median of the four corner patches.
  const samples: number[][] = [];
  for (const [cx, cy] of [[0, 0], [w - 8, 0], [0, h - 8], [w - 8, h - 8]]) {
    for (let y = cy; y < cy + 8; y++) for (let x = cx; x < cx + 8; x++) {
      const i = at(y * w + x);
      samples.push([data[i], data[i + 1], data[i + 2]]);
    }
  }
  const med = (k: number) => samples.map((s) => s[k]).sort((a, b) => a - b)[samples.length >> 1];
  const bg = [med(0), med(1), med(2)];
  const dist = (p: number) => {
    const i = at(p);
    return Math.hypot(data[i] - bg[0], data[i + 1] - bg[1], data[i + 2] - bg[2]);
  };

  // Flood fill from every border pixel through background-coloured pixels.
  const isBg = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (p: number) => {
    if (!isBg[p] && dist(p) <= tol) {
      isBg[p] = 1;
      stack.push(p);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < w * (h - 1)) push(p + w);
  }

  // Alpha mask: 0 for background, 255 for design; blurred slightly for a
  // soft edge, then background pixels forced back to 0.
  const mask = Buffer.alloc(w * h);
  for (let p = 0; p < w * h; p++) mask[p] = isBg[p] ? 0 : 255;
  // sharp may hand back more than one channel for a blurred 1-channel
  // input; read channel 0 with the stride it reports.
  let soft: Uint8Array = mask;
  if (feather > 0) {
    const r = await sharp(mask, { raw: { width: w, height: h, channels: 1 } }).blur(feather).raw().toBuffer({ resolveWithObject: true });
    const c = r.info.channels;
    soft = c === 1 ? r.data : Uint8Array.from({ length: w * h }, (_, i) => r.data[i * c]);
  }
  const out = Buffer.from(data);
  for (let p = 0; p < w * h; p++) out[at(p) + 3] = isBg[p] ? Math.min(soft[p], 0) : Math.max(soft[p], 128);
  return sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

/** Trims transparent margins and centres the design on a transparent canvas of the target size (max `fill` share of it), tagged 300 DPI. */
export async function placeOnCanvas(png: Buffer, widthPx: number, heightPx: number, fill = 0.92): Promise<Buffer> {
  const trimmed = await sharp(png).trim({ threshold: 1 }).png().toBuffer();
  const meta = await sharp(trimmed).metadata();
  const scale = Math.min((widthPx * fill) / (meta.width ?? 1), (heightPx * fill) / (meta.height ?? 1));
  const w = Math.max(1, Math.round((meta.width ?? 1) * scale));
  const h = Math.max(1, Math.round((meta.height ?? 1) * scale));
  const resized = await sharp(trimmed).resize(w, h, { kernel: 'lanczos3' }).png().toBuffer();
  return sharp({ create: { width: widthPx, height: heightPx, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: resized, left: Math.round((widthPx - w) / 2), top: Math.round((heightPx - h) / 2) }])
    .withMetadata({ density: 300 })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Share of fully transparent / fully opaque / partial pixels (tests and QA logs). */
export async function alphaStats(png: Buffer): Promise<{ transparent: number; opaque: number; partial: number }> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let t = 0, o = 0, part = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] === 0) t++;
    else if (data[i] === 255) o++;
    else part++;
  }
  const n = info.width * info.height;
  return { transparent: t / n, opaque: o / n, partial: part / n };
}

/** True when opaque design pixels reach the image border after the cut-out (the design was cut off by the frame). */
export async function touchesEdge(png: Buffer, maxShare = 0.01): Promise<boolean> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: c } = info;
  let hits = 0;
  const check = (x: number, y: number) => {
    if (data[(y * w + x) * c + 3] > 200) hits++;
  };
  for (let x = 0; x < w; x++) {
    check(x, 0);
    check(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    check(0, y);
    check(w - 1, y);
  }
  return hits / (2 * (w + h)) > maxShare;
}
