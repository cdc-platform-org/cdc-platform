// QR generator helpers (admin): the micro-LEGO QR as a list of SVG nodes (one source for the on-screen preview AND the SVG / PNG
// export, so what you see is what you download), URL validation, contrast check and the file download helpers. Free-tier exports get
// a small cdc.org.ge label in a strip below the code (withCdcCornerLabel), so the export may be taller than wide (exportSizePx).
// Rendering component: MicroLegoQrRenderer.tsx. Uploading files (photo / video -> public URL): services/adminMediaService.ts.
import QRCode from 'qrcode';
import { isSafeLogoDataUrl } from './qrLogo';

export type EcLevel = 'M' | 'Q' | 'H';
export type QrAccent = 'solid' | 'gradient';
export interface QrStyle {
  blockColor: string; // #rrggbb
  bgColor: string; // #rrggbb
  transparentBg: boolean;
  accent: QrAccent; // gradient = cyan -> violet blocks (the ecosystem accent), contrast is checked against its weaker end
  logo: boolean; // a badge in the middle (cleared modules); needs error correction Q or H
  logoImage?: string | null; // PNG data URL of an uploaded company logo (qrLogo.ts); null/absent = the AIA emblem
}
export const GRADIENT_FROM = '#22d3ee';
export const GRADIENT_TO = '#a855f7';

export interface SvgNode { tag: string; attrs: Record<string, string | number>; children?: (SvgNode | string)[] }

const UNIT = 10; // SVG units per QR module
const QUIET = 4; // quiet zone in modules (the QR standard)

/** A centre badge hides modules that only error correction can restore: M is not enough, Q works, H is recommended. */
export function effectiveEc(ec: EcLevel, logo: boolean): EcLevel { return logo && ec === 'M' ? 'Q' : ec; }

// ---------- input validation ----------
export type UrlCheck = { ok: true; url: string } | { ok: false; error: string };
export function validateQrUrl(raw: string): UrlCheck {
  const value = raw.trim();
  if (!value) return { ok: false, error: 'Enter a link.' };
  if (/\s/.test(value)) return { ok: false, error: 'The link must not contain spaces.' };
  if (value.length > 1200) return { ok: false, error: 'The link is too long for a QR code.' };
  let parsed: URL;
  try { parsed = new URL(value); } catch { return { ok: false, error: 'Enter a full link starting with https://' }; }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { ok: false, error: 'Only http:// and https:// links are allowed.' };
  if (!parsed.hostname) return { ok: false, error: 'Enter a full link starting with https://' };
  return { ok: true, url: value };
}

// ---------- colour + contrast ----------
const HEX = /^#[0-9a-fA-F]{6}$/;
export function isHex(value: string): boolean { return HEX.test(value); }
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export interface ContrastReport { ratio: number | null; level: 'ok' | 'low' | 'fail' | 'unknown'; inverted: boolean }
/** Scanners need a clear light/dark difference. Below ~3:1 codes fail, 3-4.5 are unreliable. Light-on-dark ("inverted") works on phones but not on every older scanner. */
export function analyzeContrast(style: QrStyle): ContrastReport {
  const blocks = style.accent === 'gradient' ? [GRADIENT_FROM, GRADIENT_TO] : [style.blockColor];
  if (style.transparentBg) return { ratio: null, level: 'unknown', inverted: false };
  const ratio = Math.min(...blocks.map((c) => contrastRatio(c, style.bgColor)));
  const inverted = Math.min(...blocks.map((c) => luminance(c))) > luminance(style.bgColor);
  return { ratio, level: ratio < 3 ? 'fail' : ratio < 4.5 ? 'low' : 'ok', inverted };
}

// ---------- the micro-LEGO model ----------
function finderPath(x: number, y: number): string {
  // 7x7 ring (1 module thick) + 3x3 centre as ONE even-odd path: solid, standard geometry, no studs, so every scanner locks on.
  const o = 7 * UNIT; const i = 5 * UNIT; const c = 3 * UNIT;
  const sq = (px: number, py: number, s: number) => `M${px} ${py}h${s}v${s}h${-s}z`;
  return `${sq(x, y, o)}${sq(x + UNIT, y + UNIT, i)}${sq(x + 2 * UNIT, y + 2 * UNIT, c)}`;
}

export interface QrBuild { root: SvgNode; modules: number; version: number; logoModules: number }

export function buildMicroLegoQr(text: string, ecRequested: EcLevel, style: QrStyle): QrBuild {
  const ec = effectiveEc(ecRequested, style.logo);
  const qr = QRCode.create(text, { errorCorrectionLevel: ec });
  const n = qr.modules.size;
  const total = (n + QUIET * 2) * UNIT;
  const off = QUIET * UNIT;
  const fill = style.accent === 'gradient' ? 'url(#aia-qr-grad)' : style.blockColor;

  // Centre clearing for the emblem: odd module count, ~19% of the width (about 4% of all modules, far inside the 30% that H restores).
  let logoModules = 0;
  if (style.logo) { logoModules = Math.max(5, Math.round(n * 0.19)); if (logoModules % 2 === 0) logoModules += 1; }
  const l0 = Math.floor((n - logoModules) / 2);
  const inLogo = (r: number, c: number) => logoModules > 0 && r >= l0 && r < l0 + logoModules && c >= l0 && c < l0 + logoModules;
  const inFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

  const defs: SvgNode[] = [];
  if (style.accent === 'gradient') {
    defs.push({ tag: 'linearGradient', attrs: { id: 'aia-qr-grad', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: total, y2: total }, children: [
      { tag: 'stop', attrs: { offset: 0, 'stop-color': GRADIENT_FROM } }, { tag: 'stop', attrs: { offset: 1, 'stop-color': GRADIENT_TO } },
    ] });
  }
  if (logoModules) {
    defs.push({ tag: 'linearGradient', attrs: { id: 'aia-qr-metal', x1: 0, y1: 0, x2: 1, y2: 1 }, children: [
      { tag: 'stop', attrs: { offset: 0, 'stop-color': '#f1f5f9' } }, { tag: 'stop', attrs: { offset: 0.5, 'stop-color': '#94a3b8' } }, { tag: 'stop', attrs: { offset: 1, 'stop-color': '#67e8f9' } },
    ] });
  }

  const nodes: SvgNode[] = [];
  if (defs.length) nodes.push({ tag: 'defs', attrs: {}, children: defs });
  if (!style.transparentBg) nodes.push({ tag: 'rect', attrs: { width: total, height: total, fill: style.bgColor } });

  // Finder patterns.
  const finders = [[0, 0], [n - 7, 0], [0, n - 7]];
  nodes.push({ tag: 'g', attrs: { fill }, children: finders.map(([c, r]) => ({ tag: 'path', attrs: { 'fill-rule': 'evenodd', d: finderPath(off + c * UNIT, off + r * UNIT) } })) });

  // Data modules: a block with a thin darker edge and a stud on top (white/black overlays work on solid and gradient fills alike).
  const blocks: SvgNode[] = [];
  const studs: SvgNode[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.modules.get(r, c) || inFinder(r, c) || inLogo(r, c)) continue;
      const x = off + c * UNIT; const y = off + r * UNIT;
      blocks.push({ tag: 'rect', attrs: { x: x + 0.4, y: y + 0.4, width: UNIT - 0.8, height: UNIT - 0.8, rx: 1.4 } });
      studs.push({ tag: 'circle', attrs: { cx: x + UNIT / 2, cy: y + UNIT / 2, r: 2.6 } });
    }
  }
  nodes.push({ tag: 'g', attrs: { fill, stroke: '#000', 'stroke-opacity': 0.28, 'stroke-width': 0.6 }, children: blocks });
  // The stud sits exactly where a scanner samples the module, so on a dark block (dark-on-light code) it must stay subtle or the
  // centre would read as light; on light blocks a stronger highlight is harmless.
  const darkBlocks = !style.transparentBg && Math.min(...(style.accent === 'gradient' ? [GRADIENT_FROM, GRADIENT_TO] : [style.blockColor]).map(luminance)) < luminance(style.bgColor);
  nodes.push({ tag: 'g', attrs: { fill: '#fff', 'fill-opacity': darkBlocks ? 0.1 : 0.3, stroke: '#000', 'stroke-opacity': darkBlocks ? 0.1 : 0.25, 'stroke-width': 0.4 }, children: studs });

  if (logoModules && isSafeLogoDataUrl(style.logoImage)) {
    // Company logo: on a white plate so any logo (dark, light or transparent) stays readable.
    const x = off + l0 * UNIT; const s = logoModules * UNIT; const pad = UNIT * 0.5; const inner = UNIT * 0.4;
    nodes.push({ tag: 'rect', attrs: { x: x + pad, y: x + pad, width: s - pad * 2, height: s - pad * 2, rx: 6, fill: '#ffffff', stroke: GRADIENT_FROM, 'stroke-width': 1.2 } });
    nodes.push({ tag: 'image', attrs: { x: x + pad + inner, y: x + pad + inner, width: s - (pad + inner) * 2, height: s - (pad + inner) * 2, href: style.logoImage, preserveAspectRatio: 'xMidYMid meet' } });
  } else if (logoModules) {
    const x = off + l0 * UNIT; const s = logoModules * UNIT; const pad = UNIT * 0.5;
    nodes.push({ tag: 'rect', attrs: { x: x + pad, y: x + pad, width: s - pad * 2, height: s - pad * 2, rx: 6, fill: '#0f172a', stroke: GRADIENT_FROM, 'stroke-width': 1.2 } });
    nodes.push({ tag: 'text', attrs: { x: x + s / 2, y: x + s / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-family': 'Arial, Helvetica, sans-serif', 'font-weight': 800, 'font-size': (s - pad * 2) * 0.36, 'letter-spacing': 0.5, fill: 'url(#aia-qr-metal)' }, children: ['AIA'] });
  }

  const root: SvgNode = { tag: 'svg', attrs: { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${total} ${total}`, width: total, height: total, 'shape-rendering': 'geometricPrecision' }, children: nodes };
  return { root, modules: n, version: qr.version, logoModules };
}

// ---------- free-tier corner label ----------
/** The text every free-tier export carries; a paid plan (and the admin page) exports without it. */
export const CDC_CORNER_LABEL = 'cdc.org.ge';

/**
 * Free-tier branding: adds a strip BELOW the code with a small "cdc.org.ge" in its right corner. Nothing is drawn on the matrix or
 * its 4-module quiet zone (the strip starts where the quiet zone ends), so the code scans exactly as before, logo or not. The label
 * is vector text, crisp in the SVG at any size and in the PNG at every export size (the PNG is rasterised from this SVG). It is
 * sized from the code's width (~3 % of it) so it stays equally discreet for every QR version, and drawn in a muted tone that
 * contrasts with the background: dark on a light background, light on a dark one, the block colour on a transparent one (the
 * surface it goes on must contrast with the blocks anyway). Right-aligned with the matrix's right edge.
 */
export function withCdcCornerLabel(root: SvgNode, style: QrStyle): SvgNode {
  const width = Number(root.attrs.width);
  const height = Number(root.attrs.height);
  const fontSize = Math.max(UNIT * 1.2, Math.round(width * 0.03 * 10) / 10);
  const strip = Math.round(fontSize * 2.2);
  const fill = style.transparentBg ? (style.accent === 'gradient' ? GRADIENT_TO : style.blockColor) : luminance(style.bgColor) > 0.35 ? '#0f172a' : '#ffffff';
  const children: (SvgNode | string)[] = [...(root.children ?? [])];
  if (!style.transparentBg) children.push({ tag: 'rect', attrs: { x: 0, y: height, width, height: strip, fill: style.bgColor } });
  children.push({
    tag: 'text',
    attrs: {
      x: width - QUIET * UNIT, y: height + strip / 2, 'text-anchor': 'end', 'dominant-baseline': 'central', 'font-family': 'Arial, Helvetica, sans-serif',
      'font-size': fontSize, 'font-weight': 600, 'letter-spacing': Math.round(fontSize * 0.03 * 100) / 100, fill, 'fill-opacity': 0.62, 'text-rendering': 'geometricPrecision',
    },
    children: [CDC_CORNER_LABEL],
  });
  return { ...root, attrs: { ...root.attrs, viewBox: `0 0 ${width} ${height + strip}`, height: height + strip }, children };
}

// ---------- serialisation + export ----------
/** Pixel size of an export: sizePx wide, the height in the SVG's own proportion (square, or taller with the corner label strip). */
export function exportSizePx(root: SvgNode, sizePx: number): { width: number; height: number } {
  const w = Number(root.attrs.width);
  const h = Number(root.attrs.height);
  return { width: sizePx, height: w > 0 && h > 0 ? Math.round((sizePx * h) / w) : sizePx };
}

const esc = (v: string | number) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export function serializeSvg(node: SvgNode, sizePx?: number): string {
  const attrs = { ...node.attrs, ...(sizePx && node.tag === 'svg' ? exportSizePx(node, sizePx) : {}) };
  const a = Object.entries(attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
  if (!node.children?.length) return `<${node.tag}${a}/>`;
  return `<${node.tag}${a}>${node.children.map((ch) => (typeof ch === 'string' ? esc(ch) : serializeSvg(ch))).join('')}</${node.tag}>`;
}

export function svgToPngBlob(svg: string, sizePx: number, heightPx: number = sizePx): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = sizePx; canvas.height = heightPx;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas is not available.');
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, 0, 0, sizePx, heightPx);
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed.'))), 'image/png');
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('PNG export failed.')); };
    img.src = url;
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through to the legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}
