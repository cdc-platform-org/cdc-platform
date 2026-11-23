/**
 * Product agent — bitmap → vector for coloring pages and stickers: SVG,
 * EPS and vector PDF from the same traced paths. Pure TypeScript (no native
 * binaries, no new packages), runs anywhere the backend runs.
 * Exports: VectorPath, VectorArt, traceMask, vectorizeLineArt, vectorizeColor,
 * toSvg, toEps, toVectorPdf.
 *
 * Tracing: every black/white pixel boundary becomes a directed edge (black
 * always on the right), edges are chained into closed loops (outer outlines
 * clockwise, holes counter-clockwise, so the non-zero fill rule is right in
 * all three formats), loops are reduced to corners, simplified
 * (Ramer–Douglas–Peucker) and smoothed into cubic Béziers through segment
 * midpoints. Images are traced at ≤ TRACE_MAX px on the long side and the
 * coordinates scaled back to the full page size.
 */
import sharp from 'sharp';
import { PDFDocument, rgb } from 'pdf-lib';

const TRACE_MAX = 1600;
type Pt = [number, number];

export interface VectorPath {
  d: string; // SVG path data, absolute M/C/Z in output pixels
  fill: string; // #rrggbb
  stroke?: string;
  strokeWidth?: number;
}

export interface VectorArt {
  width: number;
  height: number;
  paths: VectorPath[];
}

const R = 1, D = 2, L = 4, U = 8;
const RIGHT_OF: Record<number, number> = { [R]: D, [D]: L, [L]: U, [U]: R };
const LEFT_OF: Record<number, number> = { [R]: U, [U]: L, [L]: D, [D]: R };

/** Closed outlines of the `true` pixels of a w×h mask, in mask pixel coordinates. */
export function traceMask(mask: Uint8Array, w: number, h: number, minArea = 6): Pt[][] {
  const W = w + 1;
  const out = new Uint8Array(W * (h + 1));
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] !== 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!on(x, y)) continue;
      if (!on(x, y - 1)) out[y * W + x] |= R; // top edge, left→right
      if (!on(x + 1, y)) out[y * W + x + 1] |= D; // right edge, down
      if (!on(x, y + 1)) out[(y + 1) * W + x + 1] |= L; // bottom edge, right→left
      if (!on(x - 1, y)) out[(y + 1) * W + x] |= U; // left edge, up
    }
  }
  const step = (v: number, dir: number) => (dir === R ? v + 1 : dir === L ? v - 1 : dir === D ? v + W : v - W);
  const loops: Pt[][] = [];
  for (let start = 0; start < out.length; start++) {
    while (out[start]) {
      let dir = out[start] & R ? R : out[start] & D ? D : out[start] & L ? L : U;
      let v = start;
      const pts: Pt[] = [];
      let prevDir = -1;
      for (let guard = 0; guard < out.length * 4; guard++) {
        if (dir !== prevDir) pts.push([v % W, Math.floor(v / W)]); // corners only
        out[v] &= ~dir;
        v = step(v, dir);
        prevDir = dir;
        if (v === start) break;
        const avail = out[v];
        // At a saddle (two outgoing edges) turn right, which keeps
        // diagonally touching pixels as separate shapes.
        dir = avail & RIGHT_OF[prevDir] ? RIGHT_OF[prevDir] : avail & prevDir ? prevDir : avail & LEFT_OF[prevDir] ? LEFT_OF[prevDir] : 0;
        if (!dir) break;
      }
      if (pts.length >= 3 && Math.abs(signedArea(pts)) >= minArea) loops.push(pts);
    }
  }
  return loops;
}

function signedArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i];
    const [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

function rdp(points: Pt[], eps: number): Pt[] {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let maxD = 0, idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len;
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [points[0], points[points.length - 1]];
  return [...rdp(points.slice(0, idx + 1), eps).slice(0, -1), ...rdp(points.slice(idx), eps)];
}

function simplifyLoop(loop: Pt[], eps: number): Pt[] {
  // Split the closed loop at its farthest point so RDP has two open halves.
  let far = 0, best = 0;
  for (let i = 1; i < loop.length; i++) {
    const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const a = rdp(loop.slice(0, far + 1), eps);
  const b = rdp([...loop.slice(far), loop[0]], eps);
  const res = [...a.slice(0, -1), ...b.slice(0, -1)];
  return res.length >= 3 ? res : loop;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

// Smooth closed curve through segment midpoints, vertices as control points
// (quadratic), written as cubics so PostScript/PDF can draw it too.
function loopToPathData(loop: Pt[], scale: number): string {
  const p = loop.map(([x, y]) => [x * scale, y * scale] as Pt);
  const n = p.length;
  const mid = (i: number): Pt => [(p[i][0] + p[(i + 1) % n][0]) / 2, (p[i][1] + p[(i + 1) % n][1]) / 2];
  let d = `M${f(mid(n - 1)[0])} ${f(mid(n - 1)[1])}`;
  for (let i = 0; i < n; i++) {
    const s = mid((i - 1 + n) % n);
    const q = p[i];
    const e = mid(i);
    const c1: Pt = [s[0] + (2 / 3) * (q[0] - s[0]), s[1] + (2 / 3) * (q[1] - s[1])];
    const c2: Pt = [e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1])];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(e[0])} ${f(e[1])}`;
  }
  return `${d}Z`;
}

async function traceScale(input: Buffer): Promise<{ w: number; h: number; tw: number; th: number }> {
  const m = await sharp(input).metadata();
  const w = m.width ?? 1, h = m.height ?? 1;
  const k = Math.min(1, TRACE_MAX / Math.max(w, h));
  return { w, h, tw: Math.max(1, Math.round(w * k)), th: Math.max(1, Math.round(h * k)) };
}

/** Black line art (cleaned coloring page) → one black filled path per outline. */
export async function vectorizeLineArt(png: Buffer, opts: { eps?: number } = {}): Promise<VectorArt> {
  const { w, h, tw, th } = await traceScale(png);
  const gray = await sharp(png).flatten({ background: '#ffffff' }).grayscale().resize(tw, th, { kernel: 'lanczos3' }).raw().toBuffer();
  const mask = new Uint8Array(tw * th);
  for (let i = 0; i < mask.length; i++) mask[i] = gray[i] < 128 ? 1 : 0;
  const scale = w / tw;
  const loops = traceMask(mask, tw, th).map((l) => simplifyLoop(l, opts.eps ?? 0.8));
  return { width: w, height: h, paths: [{ d: loops.map((l) => loopToPathData(l, scale)).join(''), fill: '#000000' }] };
}

/**
 * Colour art with transparency (a sticker) → up to `colors` flat colour
 * layers, largest first, plus an optional cut-line outline of the whole
 * silhouette grown by `cutOffsetPx`.
 */
export async function vectorizeColor(png: Buffer, opts: { colors?: number; cutOffsetPx?: number } = {}): Promise<VectorArt> {
  const { w, h, tw, th } = await traceScale(png);
  const scale = w / tw;
  const { data } = await sharp(png).ensureAlpha().resize(tw, th, { kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
  // Palette: most frequent colours after 5-bit-per-channel bucketing.
  const counts = new Map<number, number>();
  for (let i = 0; i < tw * th; i++) {
    if (data[i * 4 + 3] < 128) continue;
    const key = ((data[i * 4] >> 3) << 10) | ((data[i * 4 + 1] >> 3) << 5) | (data[i * 4 + 2] >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const palette = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, opts.colors ?? 8)
    .map(([k]) => [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4]);
  const label = new Int16Array(tw * th).fill(-1);
  const area = new Array(palette.length).fill(0);
  for (let i = 0; i < tw * th; i++) {
    if (data[i * 4 + 3] < 128) continue;
    let best = 0, bd = Infinity;
    for (let c = 0; c < palette.length; c++) {
      const d = (data[i * 4] - palette[c][0]) ** 2 + (data[i * 4 + 1] - palette[c][1]) ** 2 + (data[i * 4 + 2] - palette[c][2]) ** 2;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    label[i] = best;
    area[best] += 1;
  }
  const hex = (c: number[]) => `#${c.map((v) => Math.min(255, v).toString(16).padStart(2, '0')).join('')}`;
  const paths: VectorPath[] = [];
  const order = palette.map((_, i) => i).sort((a, b) => area[b] - area[a]);
  for (const c of order) {
    const mask = new Uint8Array(tw * th);
    for (let i = 0; i < mask.length; i++) mask[i] = label[i] === c ? 1 : 0;
    const loops = traceMask(mask, tw, th, 4).map((l) => simplifyLoop(l, 0.7));
    if (loops.length) paths.push({ d: loops.map((l) => loopToPathData(l, scale)).join(''), fill: hex(palette[c]) });
  }
  if (opts.cutOffsetPx) {
    // Grow the silhouette by blurring the alpha mask and thresholding low
    // (O(pixels), same approach as stickerSheet.dieCut) instead of a
    // per-pixel disc, which is far too slow at sticker resolution.
    const r = Math.max(1, Math.round(opts.cutOffsetPx / scale));
    const alpha = Buffer.alloc(tw * th);
    for (let i = 0; i < tw * th; i++) alpha[i] = data[i * 4 + 3] >= 128 ? 255 : 0;
    const blurred = await sharp(alpha, { raw: { width: tw, height: th, channels: 1 } }).blur(Math.max(0.3, r / 2)).raw().toBuffer({ resolveWithObject: true });
    const bc = blurred.info.channels;
    const sil = new Uint8Array(tw * th);
    for (let i = 0; i < sil.length; i++) sil[i] = blurred.data[i * bc] > 12 ? 1 : 0;
    const outer = traceMask(sil, tw, th, 50).filter((l) => signedArea(l) > 0).map((l) => simplifyLoop(l, 1));
    if (outer.length) paths.push({ d: outer.map((l) => loopToPathData(l, scale)).join(''), fill: 'none', stroke: '#ec008c', strokeWidth: 3 });
  }
  return { width: w, height: h, paths };
}

export function toSvg(art: VectorArt, title = 'CDC Studio'): string {
  const body = art.paths
    .map((p) => `<path d="${p.d}" fill="${p.fill}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.strokeWidth ?? 1}"` : ''}/>`)
    .join('\n');
  const t = title.replace(/[<&>"]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${art.width} ${art.height}" width="${art.width}" height="${art.height}">\n<title>${t}</title>\n${body}\n</svg>\n`;
}

// Tokenises our own path data (absolute M / C / Z only).
function* commands(d: string): Generator<{ op: string; n: number[] }> {
  const re = /([MCZ])([^MCZ]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) yield { op: m[1], n: m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : [] };
}

const psColor = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

/** EPS (PostScript level 2) at 300 DPI: 1 px = 0.24 pt, y flipped. */
export function toEps(art: VectorArt, title = 'CDC Studio'): string {
  const k = 72 / 300;
  const W = Math.ceil(art.width * k), H = Math.ceil(art.height * k);
  const tx = (x: number) => (x * k).toFixed(2);
  const ty = (y: number) => ((art.height - y) * k).toFixed(2);
  const lines = ['%!PS-Adobe-3.0 EPSF-3.0', `%%BoundingBox: 0 0 ${W} ${H}`, `%%Title: ${title.replace(/[()\\\n]/g, '')}`, '%%Creator: CDC Studio', '%%EndComments'];
  for (const p of art.paths) {
    lines.push('newpath');
    for (const c of commands(p.d)) {
      if (c.op === 'M') lines.push(`${tx(c.n[0])} ${ty(c.n[1])} moveto`);
      else if (c.op === 'C') for (let i = 0; i + 5 < c.n.length; i += 6) lines.push(`${tx(c.n[i])} ${ty(c.n[i + 1])} ${tx(c.n[i + 2])} ${ty(c.n[i + 3])} ${tx(c.n[i + 4])} ${ty(c.n[i + 5])} curveto`);
      else lines.push('closepath');
    }
    if (p.fill !== 'none') lines.push(`${psColor(p.fill)} setrgbcolor fill`);
    else lines.push(`${psColor(p.stroke ?? '#000000')} setrgbcolor ${((p.strokeWidth ?? 1) * k).toFixed(2)} setlinewidth stroke`);
  }
  lines.push('showpage', '%%EOF');
  return `${lines.join('\n')}\n`;
}

/** Vector PDF: one page of the given physical size (pt), art fitted inside a margin. */
export async function toVectorPdf(art: VectorArt, page: { wPt: number; hPt: number; marginPt?: number }, title = 'CDC Studio'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('CDC Studio');
  const pg = doc.addPage([page.wPt, page.hPt]);
  const m = page.marginPt ?? 36;
  const scale = Math.min((page.wPt - 2 * m) / art.width, (page.hPt - 2 * m) / art.height);
  const x = (page.wPt - art.width * scale) / 2;
  const yTop = page.hPt - (page.hPt - art.height * scale) / 2;
  const color = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
  for (const p of art.paths) {
    if (p.fill !== 'none') pg.drawSvgPath(p.d, { x, y: yTop, scale, color: color(p.fill), borderWidth: 0 });
    else pg.drawSvgPath(p.d, { x, y: yTop, scale, borderColor: color(p.stroke ?? '#000000'), borderWidth: (p.strokeWidth ?? 1) * scale });
  }
  return Buffer.from(await doc.save());
}
