/**
 * Photo to CNC DXF: SVG output.
 * Exports: toSvg, toLayerGeometry, LayerGeometry.
 *
 *  toSvg(drawing)                     the .svg download: exact millimetre size, viewBox origin (0,0), one Inkscape /
 *                                     LightBurn layer group per CAM layer (CUT #FF0000, ENGRAVE #0000FF, ENGRAVE_LINE #00FFFF), hairline strokes.
 *  toSvg(drawing, { preview: true })  the live preview image: a small margin, thicker strokes, white paper; with
 *                                     `watermark` a repeated "PREVIEW" mark (the free demo preview is not a usable file).
 *  toLayerGeometry(drawing)           path data per layer for the in-page Pre-Flight view over a material background.
 * The drawing's y points up (DXF); SVG's y points down, so the geometry is flipped once on the group.
 */
import { LAYER_COLORS, LAYER_CUT, LAYER_ENGRAVE, LAYER_ENGRAVE_LINE, type Layer, type VectorDrawing } from './types';

function pathData(drawing: VectorDrawing, layer: Layer): string {
  return drawing.paths
    .filter((p) => p.layer === layer)
    .map((p) => `M${p.points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join('L')}${p.closed ? 'Z' : ''}`)
    .join('');
}

export interface LayerGeometry {
  widthMm: number;
  heightMm: number;
  /** SVG path data in millimetres, y up (flip with translate(0 h) scale(1 -1)). */
  cut: string;
  engrave: string;
  /** Single-pass centre lines; empty when the drawing has none. */
  engraveLine: string;
}

export function toLayerGeometry(drawing: VectorDrawing): LayerGeometry {
  return { widthMm: drawing.widthMm, heightMm: drawing.heightMm, cut: pathData(drawing, LAYER_CUT), engrave: pathData(drawing, LAYER_ENGRAVE), engraveLine: pathData(drawing, LAYER_ENGRAVE_LINE) };
}

export function toSvg(drawing: VectorDrawing, options: { preview?: boolean; watermark?: boolean } = {}): string {
  const w = drawing.widthMm;
  const h = drawing.heightMm;
  const flip = `translate(0 ${h.toFixed(3)}) scale(1 -1)`;
  const layers = ([LAYER_CUT, LAYER_ENGRAVE, LAYER_ENGRAVE_LINE] as const).map((layer) => {
    const d = pathData(drawing, layer);
    if (!d) return '';
    return `<g id="${layer}" inkscape:groupmode="layer" inkscape:label="${layer}" stroke="${LAYER_COLORS[layer].hex}"><path d="${d}"/></g>`;
  }).join('');
  const ns = 'xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"';

  if (!options.preview) {
    // The file: 0.1 mm hairlines (LightBurn and Glowforge treat thin strokes as vector cuts), no background.
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg ${ns} width="${w.toFixed(3)}mm" height="${h.toFixed(3)}mm" viewBox="0 0 ${w.toFixed(3)} ${h.toFixed(3)}"><g transform="${flip}" fill="none" stroke-width="0.1" stroke-linejoin="round" stroke-linecap="round">${layers}</g></svg>\n`;
  }

  const pad = Math.max(4, w * 0.04);
  const vw = w + pad * 2;
  const vh = h + pad * 2;
  const stroke = Math.max(0.15, w / 600);
  let mark = '';
  if (options.watermark) {
    const size = Math.max(10, w / 7);
    const cells: string[] = [];
    for (let y = size; y < vh + size; y += size * 2.2) for (let x = 0; x < vw + size * 4; x += size * 5) cells.push(`<text x="${(x - pad).toFixed(1)}" y="${(y - pad).toFixed(1)}">PREVIEW</text>`);
    mark = `<g fill="#0f172a" fill-opacity="0.16" font-family="Arial,sans-serif" font-weight="700" font-size="${size.toFixed(1)}" transform="rotate(-24 ${(w / 2).toFixed(1)} ${(h / 2).toFixed(1)})">${cells.join('')}</g>`;
  }
  return `<svg ${ns} viewBox="${(-pad).toFixed(2)} ${(-pad).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}" width="${vw.toFixed(1)}mm" height="${vh.toFixed(1)}mm"><rect x="${(-pad).toFixed(2)}" y="${(-pad).toFixed(2)}" width="${vw.toFixed(2)}" height="${vh.toFixed(2)}" fill="#ffffff"/><g transform="${flip}" fill="none" stroke-width="${stroke.toFixed(3)}" stroke-linejoin="round" stroke-linecap="round">${layers}</g>${mark}</svg>`;
}
