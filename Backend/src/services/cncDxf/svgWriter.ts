/**
 * Photo to CNC DXF: SVG writer (millimetre viewBox) for the live preview and the .svg download.
 * Exports: toSvg.
 * Cut lines are red, engraving blue. `watermark` overlays a repeated "PREVIEW" mark: the free demo preview
 * shows the result but is not a usable file.
 */
import { LAYER_CUT, type VectorDrawing } from './types';
import { drawingExtents } from './geometry';

export function toSvg(drawing: VectorDrawing, options: { watermark?: boolean } = {}): string {
  const pad = Math.max(4, drawing.widthMm * 0.04);
  const ext = drawingExtents(drawing.paths, drawing.widthMm, drawing.heightMm);
  // The view covers every path (an oval cut line sticks out of the picture), not only the picture rectangle.
  const minX = ext.minX - pad;
  const w = ext.maxX - ext.minX + pad * 2;
  const h = ext.maxY - ext.minY + pad * 2;
  // SVG y points down, the drawing's y points up: flip once on the group; the view's top is the drawing's maxY.
  const minY = drawing.heightMm - ext.maxY - pad;
  const flip = `translate(0 ${drawing.heightMm.toFixed(3)}) scale(1 -1)`;
  const stroke = Math.max(0.15, drawing.widthMm / 600);
  const body = drawing.paths.map((p) => {
    const d = `M${p.points.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join('L')}${p.closed ? 'Z' : ''}`;
    return `<path d="${d}" stroke="${p.layer === LAYER_CUT ? '#e11d48' : '#2563eb'}"/>`;
  }).join('');
  let mark = '';
  if (options.watermark) {
    const size = Math.max(10, drawing.widthMm / 7);
    const cells: string[] = [];
    for (let y = size; y < h + size; y += size * 2.2) for (let x = 0; x < w + size * 4; x += size * 5) cells.push(`<text x="${(minX + x).toFixed(1)}" y="${(minY + y).toFixed(1)}">PREVIEW</text>`);
    mark = `<g fill="#0f172a" fill-opacity="0.16" font-family="Arial,sans-serif" font-weight="700" font-size="${size.toFixed(1)}" transform="rotate(-24 ${(w / 2).toFixed(1)} ${(h / 2).toFixed(1)})">${cells.join('')}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}" width="${w.toFixed(1)}mm" height="${h.toFixed(1)}mm"><rect x="${minX.toFixed(2)}" y="${minY.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="#ffffff"/><g transform="${flip}" fill="none" stroke-width="${stroke.toFixed(3)}" stroke-linejoin="round" stroke-linecap="round">${body}</g>${mark}</svg>`;
}
