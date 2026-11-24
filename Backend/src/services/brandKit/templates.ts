/**
 * Brand-kit slide templates. renderSlide(template, data, locale, size) builds a
 * deterministic JPEG (or transparent PNG for reel overlays) with sharp:
 * photo layers composited from the product's mockups, plus one SVG overlay
 * whose text is outlined by ./typography.ts (never <text>, never system fonts).
 *
 * Templates: hero, mockup, detail, sizeGuide, cta, story (1080x1920, IG safe
 * zones top 250 / bottom 340 kept free of key content), pin (1000x1500),
 * plus reelHook / reelFrame (transparent PNG overlays for ./reel.ts).
 * Look: editorial — paper background, thin rules, tracked caps, no emoji.
 */
import sharp from 'sharp';
import { brandKit, COPY, Locale } from './config';
import { measureText, textBlock, textLine, TextStyle } from './typography';

export type TemplateId = 'hero' | 'mockup' | 'detail' | 'sizeGuide' | 'cta' | 'story' | 'pin' | 'reelHook' | 'reelFrame';

export interface SizeEntry {
  label: string; // "2:3"
  ratio: number; // height / width
  fits: string; // "20×30, 40×60 cm; 8×12 in"
}

export interface SlideData {
  title: string;
  images: Buffer[]; // [0] main mockup, [1] optional second image
  kicker?: string;
  priceLabel?: string; // already formatted, e.g. "15 ₾" / "$9.00"
  ctaLabel?: string;
  shortUrl?: string;
  sizes?: SizeEntry[];
  focus?: { x: number; y: number }; // 0..1 centre of the detail crop
  zoom?: number; // detail crop: share of the artwork shown, default 0.62
  hook?: string; // reelHook text
}

export interface Size { width: number; height: number }

export const DEFAULT_SIZES: Record<TemplateId, Size> = {
  hero: { width: 1080, height: 1350 },
  mockup: { width: 1080, height: 1350 },
  detail: { width: 1080, height: 1350 },
  sizeGuide: { width: 1080, height: 1350 },
  cta: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  pin: { width: 1000, height: 1500 },
  reelHook: { width: 1080, height: 1920 },
  reelFrame: { width: 1080, height: 1920 },
};

/** Instagram UI covers these bands of a 1080x1920 story/reel. */
export const STORY_SAFE = { top: 250, bottom: 340 };

const LIMIT = { limitInputPixels: 60_000_000 };
type Layer = sharp.OverlayOptions;

async function cover(img: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(img, LIMIT).rotate().flatten({ background: '#ffffff' }).resize(width, height, { fit: 'cover', position: 'attention' }).toBuffer();
}

async function contain(img: Buffer, width: number, height: number): Promise<Buffer> {
  return sharp(img, LIMIT).rotate().flatten({ background: '#ffffff' }).resize(width, height, { fit: 'cover', position: 'centre' }).toBuffer();
}

export interface Box { x: number; y: number; w: number; h: number } // 0..1 of the image

/**
 * Where the artwork sits in a room mockup: the most colourful region (walls,
 * floors and furniture in our mockup library are muted). Column/row
 * projections of a chroma mask, widened around the peak. Falls back to the
 * whole image for flat artwork or low-contrast scenes.
 */
export async function artworkBox(img: Buffer): Promise<Box> {
  const W = 96;
  const H = 72;
  const { data } = await sharp(img, LIMIT).rotate().flatten({ background: '#ffffff' }).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const chroma = new Float32Array(W * H);
  let max = 0;
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 3];
    const g = data[i * 3 + 1];
    const b = data[i * 3 + 2];
    chroma[i] = Math.max(r, g, b) - Math.min(r, g, b);
    max = Math.max(max, chroma[i]);
  }
  if (max < 40) return { x: 0, y: 0, w: 1, h: 1 };
  const cols = new Array(W).fill(0);
  const rows = new Array(H).fill(0);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (chroma[y * W + x] > max * 0.45) {
        cols[x]++;
        rows[y]++;
      }
    }
  }
  const span = (v: number[]) => {
    const peak = Math.max(...v);
    const on = v.map((n) => n >= peak * 0.3);
    let best = { start: 0, end: 0, mass: -1 };
    for (let i = 0; i < v.length; ) {
      if (!on[i]) {
        i++;
        continue;
      }
      let j = i;
      // Bridge 1-cell gaps (frame edges, gutters between a set of prints).
      while (j + 1 < v.length && (on[j + 1] || (j + 2 < v.length && on[j + 2]))) j++;
      const mass = v.slice(i, j + 1).reduce((a, b) => a + b, 0);
      if (mass > best.mass) best = { start: i, end: j, mass };
      i = j + 1;
    }
    return best;
  };
  const c = span(cols);
  const r = span(rows);
  const box = { x: c.start / W, y: r.start / H, w: (c.end - c.start + 1) / W, h: (r.end - r.start + 1) / H };
  return box.w < 0.08 || box.h < 0.08 ? { x: 0, y: 0, w: 1, h: 1 } : box;
}

/**
 * High-res crop of the artwork, enlarged to the frame. With no focus given the
 * crop is centred on artworkBox() and `fill` of its smaller side (0.7 = a close-up).
 */
async function detailCrop(img: Buffer, width: number, height: number, focus?: { x: number; y: number }, fill = 0.7): Promise<Buffer> {
  const base = sharp(img, LIMIT).rotate().flatten({ background: '#ffffff' });
  const meta = await base.metadata();
  const W = meta.width ?? width;
  const H = meta.height ?? height;
  const box = focus ? { x: focus.x - 0.15, y: focus.y - 0.15, w: 0.3, h: 0.3 } : await artworkBox(img);
  const aspect = width / height;
  const bw = box.w * W;
  const bh = box.h * H;
  // Largest frame-shaped box inside the artwork, then `fill` of it.
  let cw = Math.min(bw, bh * aspect) * fill;
  let ch = cw / aspect;
  cw = Math.max(16, Math.min(W, Math.round(cw)));
  ch = Math.max(16, Math.min(H, Math.round(ch)));
  const cx = (box.x + box.w / 2) * W;
  const cy = (box.y + box.h / 2) * H;
  const left = Math.round(Math.min(Math.max(cx - cw / 2, 0), W - cw));
  const top = Math.round(Math.min(Math.max(cy - ch / 2, 0), H - ch));
  return base.extract({ left, top, width: cw, height: ch }).resize(width, height, { kernel: 'lanczos3' }).sharpen({ sigma: 0.6 }).toBuffer();
}

// ---- shared SVG pieces ------------------------------------------------------

const svg = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

function styles(u: number) {
  const kit = brandKit();
  const p = kit.palette;
  const t = (s: Partial<TextStyle> & { size: number }): TextStyle => ({ family: kit.fonts.text, weight: 400, color: p.ink, ...s, size: s.size * u });
  const d = (s: Partial<TextStyle> & { size: number }): TextStyle => ({ family: kit.fonts.display, weight: 500, color: p.ink, ...s, size: s.size * u });
  return { kit, p, t, d };
}

function wordmark(x: number, baseline: number, u: number, align: 'left' | 'center' | 'right' = 'left', size = 20, color?: string): string {
  const { kit, p, d } = styles(u);
  return textLine(kit.wordmark, x, baseline, d({ size, weight: 600, letterSpacing: 0.28, color: color ?? p.ink }), align);
}

/** Subtle corner watermark (~10 % opacity) on photo templates. */
function watermark(w: number, u: number, top = 64): string {
  const { kit, p } = styles(u);
  return `<g data-role="watermark" opacity="${kit.watermark.opacity}">${wordmark(w - 56 * u, top * u, u, 'right', 18, p.ink)}</g>`;
}

/** Paper brand bar along the bottom: rule, wordmark left, kicker right. */
function brandBar(w: number, h: number, u: number, kicker?: string): string {
  const { p, t } = styles(u);
  const barH = 112 * u;
  return (
    `<rect data-role="brand-bar" x="0" y="${h - barH}" width="${w}" height="${barH}" fill="${p.background}"/>` +
    `<rect x="56" y="${h - barH}" width="${w - 112 * u}" height="${Math.max(1, 1.5 * u)}" fill="${p.rule}"/>` +
    wordmark(56 * u, h - barH / 2 + 7 * u, u) +
    (kicker ? textLine(kicker, w - 56 * u, h - barH / 2 + 8 * u, t({ size: 22, weight: 500, color: p.muted, letterSpacing: 0.04 }), 'right', w * 0.5) : '')
  );
}

// ---- templates --------------------------------------------------------------

async function photoSlide(kind: 'hero' | 'mockup' | 'detail', data: SlideData, locale: Locale, s: Size): Promise<{ layers: Layer[]; overlay: string }> {
  const { width: w, height: h } = s;
  const u = w / 1080;
  const c = COPY[locale];
  const barH = Math.round(112 * u);
  const src = kind === 'mockup' ? data.images[1] ?? data.images[0] : data.images[0];
  const photo = kind === 'detail' ? await detailCrop(src, w, h - barH, data.focus, data.zoom ?? 0.62) : await cover(src, w, h - barH);
  const { p, t } = styles(u);
  let overlay = brandBar(w, h, u, data.kicker ?? (kind === 'hero' ? c.newCollection : kind === 'mockup' ? c.inRoom : data.title));
  overlay += watermark(w, u);
  if (kind === 'detail') {
    // Small paper label, top left: "A closer look".
    const label = c.detail;
    const style = t({ size: 20, weight: 600, letterSpacing: 0.16, color: p.ink });
    overlay += `<rect x="${56 * u}" y="${56 * u}" width="${Math.min(w * 0.6, measureText(label.toUpperCase(), style) + 48 * u)}" height="${52 * u}" fill="${p.background}" opacity="0.94"/>`;
    overlay += textLine(label.toUpperCase(), 80 * u, 90 * u, style, 'left', w * 0.55);
  }
  return { layers: [{ input: photo, top: 0, left: 0 }], overlay };
}

async function sizeGuide(data: SlideData, locale: Locale, s: Size): Promise<{ layers: Layer[]; overlay: string }> {
  const { width: w, height: h } = s;
  const u = w / 1080;
  const c = COPY[locale];
  const { p, t, d } = styles(u);
  const m = 80 * u;
  let o = wordmark(m, 112 * u, u);
  // Mats (surface colour) go in the background layer, under the artwork crops; frames are strokes only.
  let mats = `<rect width="${w}" height="${h}" fill="${p.background}"/>`;
  o += `<rect x="${m}" y="${136 * u}" width="${64 * u}" height="${2 * u}" fill="${p.accent}"/>`;
  const head = textBlock(c.sizesTitle, m, 170 * u, d({ size: 64, weight: 600 }), { maxWidth: w - 2 * m, maxLines: 1 });
  o += head.svg;
  const lead = textBlock(c.sizesLead, m, 170 * u + head.height + 18 * u, t({ size: 27, color: p.muted }), { maxWidth: w - 2 * m, maxLines: 2, lineHeight: 1.35 });
  o += lead.svg;

  const sizes = (data.sizes ?? []).slice(0, 6);
  const cols = 3;
  const cellW = (w - 2 * m) / cols;
  const frameW = cellW * 0.6;
  const maxRatio = Math.max(...sizes.map((x) => x.ratio), 1);
  const rowH = frameW * maxRatio + 120 * u;
  const gridTop = 420 * u;
  const layers: Layer[] = [];
  const mat = Math.round(7 * u);
  // A single-frame mockup shows the artwork best; the hero often holds a set of three.
  const art = data.images[1] ?? data.images[0];
  for (let i = 0; i < sizes.length; i++) {
    const sz = sizes[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const fw = Math.round(frameW);
    const fh = Math.round(frameW * sz.ratio);
    const cx = m + col * cellW + cellW / 2;
    // Frames stand on one baseline per row so the proportions compare at a glance.
    const bottom = gridTop + row * rowH + frameW * maxRatio;
    const x = Math.round(cx - fw / 2);
    const y = Math.round(bottom - fh);
    mats += `<rect x="${x}" y="${y}" width="${fw}" height="${fh}" fill="${p.surface}"/>`;
    o += `<rect data-role="size-frame" data-ratio="${sz.label}" x="${x}" y="${y}" width="${fw}" height="${fh}" fill="none" stroke="${p.ink}" stroke-width="${Math.max(1, 2 * u)}"/>`;
    if (art && fw - 2 * mat > 8 && fh - 2 * mat > 8) {
      layers.push({ input: await detailCrop(art, fw - 2 * mat, fh - 2 * mat, undefined, 1), left: x + mat, top: y + mat });
    }
    o += textLine(sz.label, cx, bottom + 44 * u, d({ size: 28, weight: 600 }), 'center', cellW - 12 * u);
    o += textBlock(sz.fits, cx, bottom + 56 * u, t({ size: 16, color: p.muted }), { maxWidth: cellW - 16 * u, maxLines: 2, align: 'center', lineHeight: 1.3 }).svg;
  }
  o += `<rect x="${m}" y="${h - 132 * u}" width="${w - 2 * m}" height="${Math.max(1, 1.5 * u)}" fill="${p.rule}"/>`;
  o += textBlock(c.sizesNote, m, h - 112 * u, t({ size: 20, color: p.muted }), { maxWidth: w - 2 * m, maxLines: 2 }).svg;
  return { layers: [{ input: svg(w, h, mats), top: 0, left: 0 }, ...layers], overlay: o };
}

async function cta(data: SlideData, locale: Locale, s: Size): Promise<{ layers: Layer[]; overlay: string }> {
  const { width: w, height: h } = s;
  const u = w / 1080;
  const c = COPY[locale];
  const { kit, p, t, d } = styles(u);
  const m = 90 * u;
  const imgW = Math.round(w - 2 * m);
  const imgH = Math.round(h * 0.47);
  const imgTop = Math.round(96 * u);
  const layers: Layer[] = [
    { input: svg(w, h, `<rect width="${w}" height="${h}" fill="${p.background}"/>`), top: 0, left: 0 },
    { input: await contain(data.images[0], imgW, imgH), top: imgTop, left: Math.round(m) },
  ];
  let o = `<rect x="${m}" y="${imgTop}" width="${imgW}" height="${imgH}" fill="none" stroke="${p.rule}" stroke-width="${Math.max(1, 1.5 * u)}"/>`;
  let y = imgTop + imgH + 70 * u;
  const title = textBlock(data.title, w / 2, y, d({ size: 52, weight: 600 }), { maxWidth: w - 2 * m, maxLines: 2, align: 'center', lineHeight: 1.18 });
  o += title.svg;
  y += title.height + 30 * u;
  if (data.priceLabel) {
    o += textLine(`${c.priceFrom}  ${data.priceLabel}`, w / 2, y + 30 * u, t({ size: 30, weight: 500, color: p.accent, letterSpacing: 0.04 }), 'center');
    y += 70 * u;
  }
  const bw = 560 * u;
  const bh = 86 * u;
  o += `<rect data-role="cta-button" x="${w / 2 - bw / 2}" y="${y}" width="${bw}" height="${bh}" fill="${p.ink}"/>`;
  o += textLine((data.ctaLabel ?? c.shopCta).toUpperCase(), w / 2, y + bh / 2 + 9 * u, t({ size: 24, weight: 600, color: p.background, letterSpacing: 0.18 }), 'center', bw - 40 * u);
  y += bh + 50 * u;
  o += textLine(data.shortUrl ?? kit.shortUrl[locale], w / 2, y, t({ size: 24, color: p.muted, letterSpacing: 0.02 }), 'center', w - 2 * m);
  o += wordmark(w / 2, h - 56 * u, u, 'center', 18);
  return { layers, overlay: o };
}

async function story(data: SlideData, locale: Locale, s: Size): Promise<{ layers: Layer[]; overlay: string }> {
  const { width: w, height: h } = s;
  const u = w / 1080;
  const c = COPY[locale];
  const { kit, p, t, d } = styles(u);
  const top = STORY_SAFE.top * (h / 1920);
  const safeBottom = h - STORY_SAFE.bottom * (h / 1920);
  const m = 90 * u;
  let o = wordmark(w / 2, top + 40 * u, u, 'center', 20);
  const kicker = (data.kicker ?? c.newDrop).toUpperCase();
  o += `<rect x="${w / 2 - 210 * u}" y="${top + 86 * u}" width="${110 * u}" height="${1.5 * u}" fill="${p.accent}"/>`;
  o += `<rect x="${w / 2 + 100 * u}" y="${top + 86 * u}" width="${110 * u}" height="${1.5 * u}" fill="${p.accent}"/>`;
  o += textLine(kicker, w / 2, top + 95 * u, t({ size: 24, weight: 600, color: p.accent, letterSpacing: 0.22 }), 'center', 180 * u);
  const title = textBlock(data.title, w / 2, top + 130 * u, d({ size: 58, weight: 600 }), { maxWidth: w - 2 * m, maxLines: 2, align: 'center', lineHeight: 1.15 });
  o += title.svg;
  const imgTop = Math.round(top + 150 * u + title.height + 20 * u);
  const ctaH = 140 * u;
  const imgH = Math.round(safeBottom - ctaH - imgTop);
  const imgW = Math.round(w - 2 * m);
  o += `<rect x="${m}" y="${imgTop}" width="${imgW}" height="${imgH}" fill="none" stroke="${p.rule}" stroke-width="${1.5 * u}"/>`;
  o += textLine((data.ctaLabel ?? c.storyCta).toUpperCase(), w / 2, safeBottom - 78 * u, t({ size: 28, weight: 600, letterSpacing: 0.16 }), 'center', w - 2 * m);
  o += textLine(data.shortUrl ?? kit.shortUrl[locale], w / 2, safeBottom - 30 * u, t({ size: 24, color: p.muted }), 'center', w - 2 * m);
  const layers: Layer[] = [
    { input: svg(w, h, `<rect width="${w}" height="${h}" fill="${p.background}"/>`), top: 0, left: 0 },
    { input: await cover(data.images[0], imgW, imgH), top: imgTop, left: Math.round(m) },
  ];
  return { layers, overlay: o };
}

async function pin(data: SlideData, locale: Locale, s: Size): Promise<{ layers: Layer[]; overlay: string }> {
  const { width: w, height: h } = s;
  const u = w / 1000;
  const c = COPY[locale];
  const { kit, p, t, d } = styles(u);
  const imgH = Math.round(h * 0.68);
  const m = 70 * u;
  let o = `<rect x="0" y="${imgH}" width="${w}" height="${h - imgH}" fill="${p.background}"/>`;
  o += `<rect x="${m}" y="${imgH + 54 * u}" width="${56 * u}" height="${2 * u}" fill="${p.accent}"/>`;
  const title = textBlock(data.title, m, imgH + 78 * u, d({ size: 50, weight: 600 }), { maxWidth: w - 2 * m, maxLines: 2, lineHeight: 1.15 });
  o += title.svg;
  o += textLine(data.kicker ?? c.instantDownload, m, imgH + 100 * u + title.height + 20 * u, t({ size: 24, color: p.muted }), 'left', w - 2 * m);
  o += `<rect x="${m}" y="${h - 110 * u}" width="${w - 2 * m}" height="${1.5 * u}" fill="${p.rule}"/>`;
  o += wordmark(m, h - 58 * u, u);
  o += textLine(data.shortUrl ?? kit.shortUrl[locale], w - m, h - 58 * u, t({ size: 22, color: p.muted }), 'right', w * 0.5);
  o += watermark(w, u);
  return { layers: [{ input: await cover(data.images[0], w, imgH), top: 0, left: 0 }], overlay: o };
}

/** First-seconds hook card for a reel: transparent PNG, panel in the upper third. */
function reelHook(data: SlideData, locale: Locale, s: Size): { layers: Layer[]; overlay: string } {
  const { width: w } = s;
  const u = w / 1080;
  const { p, t, d } = styles(u);
  const m = 110 * u;
  const top = STORY_SAFE.top + 40 * u;
  const body = textBlock(data.hook ?? data.title, w / 2, top + 92 * u, d({ size: 60, weight: 600 }), { maxWidth: w - 2 * m - 60 * u, maxLines: 3, align: 'center', lineHeight: 1.15 });
  const panelH = body.height + 150 * u;
  let o = `<rect data-role="hook-panel" x="${m}" y="${top}" width="${w - 2 * m}" height="${panelH}" fill="${p.background}" opacity="0.96"/>`;
  o += textLine((data.kicker ?? COPY[locale].newDrop).toUpperCase(), w / 2, top + 58 * u, t({ size: 22, weight: 600, color: p.accent, letterSpacing: 0.22 }), 'center', w - 2 * m);
  o += body.svg;
  return { layers: [], overlay: o };
}

/** Persistent reel frame: wordmark in the top padding, short URL at the bottom. Transparent PNG. */
function reelFrame(data: SlideData, locale: Locale, s: Size): { layers: Layer[]; overlay: string } {
  const { width: w, height: h } = s;
  const u = w / 1080;
  const { kit, p, t } = styles(u);
  let o = wordmark(w / 2, 175 * u, u, 'center', 22);
  o += `<rect x="${w / 2 - 32 * u}" y="${200 * u}" width="${64 * u}" height="${2 * u}" fill="${p.accent}"/>`;
  o += textLine(data.shortUrl ?? kit.shortUrl[locale], w / 2, h - 140 * u, t({ size: 26, color: p.muted }), 'center', w - 200 * u);
  return { layers: [], overlay: o };
}

export interface RenderedSlide {
  buffer: Buffer;
  width: number;
  height: number;
  format: 'jpeg' | 'png';
  overlaySvg: string; // kept for tests: proves text was outlined and the watermark exists
}

export async function renderSlide(template: TemplateId, data: SlideData, locale: Locale, size?: Size): Promise<RenderedSlide> {
  const s = size ?? DEFAULT_SIZES[template];
  if (!data.images.length && !['reelHook', 'reelFrame'].includes(template)) throw new Error(`Template ${template} needs at least one image.`);
  const built =
    template === 'hero' || template === 'mockup' || template === 'detail'
      ? await photoSlide(template, data, locale, s)
      : template === 'sizeGuide'
        ? await sizeGuide(data, locale, s)
        : template === 'cta'
          ? await cta(data, locale, s)
          : template === 'story'
            ? await story(data, locale, s)
            : template === 'pin'
              ? await pin(data, locale, s)
              : template === 'reelHook'
                ? reelHook(data, locale, s)
                : reelFrame(data, locale, s);
  const transparent = template === 'reelHook' || template === 'reelFrame';
  const overlaySvg = svg(s.width, s.height, built.overlay).toString();
  const base = sharp({ create: { width: s.width, height: s.height, channels: 4, background: transparent ? { r: 0, g: 0, b: 0, alpha: 0 } : brandKit().palette.background } });
  const composed = base.composite([...built.layers, { input: Buffer.from(overlaySvg), top: 0, left: 0 }]);
  const buffer = transparent ? await composed.png().toBuffer() : await sharp(await composed.png().toBuffer()).flatten({ background: '#ffffff' }).jpeg({ quality: 90, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
  return { buffer, width: s.width, height: s.height, format: transparent ? 'png' : 'jpeg', overlaySvg };
}
