/**
 * Photo to CNC DXF: high-resolution JPG of the finished contours (in the .zip and as its own download).
 * Exports: toJpg, jpgSize, JPG_MIN_WIDTH_PX (every normal drawing; only a >5:1 tall strip is narrower).
 *
 * The vectors (toLayerGeometry, svgWriter.ts) are drawn as an SVG with a pixel size and rendered by sharp (librsvg,
 * anti-aliased) onto white paper: a picture to show a client, print or post, not a machine file (that is the DXF).
 * Both CAM layers are drawn dark so the lines read well on paper; CUT a touch heavier than ENGRAVE.
 */
import sharp from 'sharp';
import { toLayerGeometry } from './svgWriter';
import type { VectorDrawing } from './types';

export const JPG_MIN_WIDTH_PX = 2400;
const TARGET_WIDTH_PX = 3000;
/** A tall drawing is narrowed, first down to JPG_MIN_WIDTH_PX ... */
const SOFT_MAX_HEIGHT_PX = 7200;
/** ... and only a strip-like one (more than 5x taller than wide) below it: memory per request stays bounded. */
const HARD_MAX_HEIGHT_PX = 12000;
const MAX_PIXELS = TARGET_WIDTH_PX * HARD_MAX_HEIGHT_PX;
const QUALITY = 92;

/** Pixel size for a drawing with the margin included (aspect ratio kept). */
export function jpgSize(viewW: number, viewH: number): { width: number; height: number } {
  let width = TARGET_WIDTH_PX;
  let height = Math.round((width * viewH) / viewW);
  if (height > SOFT_MAX_HEIGHT_PX) {
    width = Math.max(JPG_MIN_WIDTH_PX, Math.round((SOFT_MAX_HEIGHT_PX * viewW) / viewH));
    height = Math.round((width * viewH) / viewW);
  }
  if (height > HARD_MAX_HEIGHT_PX) {
    width = Math.max(1, Math.round((HARD_MAX_HEIGHT_PX * viewW) / viewH));
    height = HARD_MAX_HEIGHT_PX;
  }
  return { width, height };
}

export async function toJpg(drawing: VectorDrawing): Promise<Buffer> {
  const geo = toLayerGeometry(drawing);
  const w = Math.max(geo.widthMm, 1);
  const h = Math.max(geo.heightMm, 1);
  const pad = Math.max(w, h) * 0.06;
  const vw = w + pad * 2;
  const vh = h + pad * 2;
  const { width, height } = jpgSize(vw, vh);
  // Stroke widths in millimetres that come out at about 4 px (CUT) and 3 px (ENGRAVE) whatever the drawing size.
  const mmPerPx = vw / width;
  const flip = `translate(0 ${h.toFixed(3)}) scale(1 -1)`;
  const layer = (d: string, color: string, px: number) => (d ? `<path d="${d}" stroke="${color}" stroke-width="${(px * mmPerPx).toFixed(4)}"/>` : '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${(-pad).toFixed(3)} ${(-pad).toFixed(3)} ${vw.toFixed(3)} ${vh.toFixed(3)}">`
    + `<rect x="${(-pad).toFixed(3)}" y="${(-pad).toFixed(3)}" width="${vw.toFixed(3)}" height="${vh.toFixed(3)}" fill="#ffffff"/>`
    + `<g transform="${flip}" fill="none" stroke-linejoin="round" stroke-linecap="round">${layer(geo.engraveLine, '#0e7490', 2)}${layer(geo.engrave, '#334155', 3)}${layer(geo.cut, '#0f172a', 4)}</g></svg>`;
  return sharp(Buffer.from(svg), { limitInputPixels: MAX_PIXELS })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: QUALITY, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer();
}
