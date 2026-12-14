/**
 * Photo to CNC DXF: splits an ink mask into FILLS (areas worth burning) and STROKES (lines thinner than a laser line).
 * Exports: splitStrokes.
 *
 * A stroke traced as an outline becomes a double loop (two parallel lines the laser burns twice, 0.3 mm apart); the
 * right output is one centre line. The split is a morphological opening: ink that survives erosion + dilation by
 * half the stroke width is a fill; what the opening removes is a stroke, unless it is just the corner fringe of a fill
 * (too small to be a line). Strokes are thinned to centre lines (skeleton.ts); fills go on to normal loop tracing.
 */
import { cleanMask, type Mask } from './trace';
import { dilateRound } from './raster';
import { centerlines } from './skeleton';
import type { Pt } from './types';

export interface StrokeSplit {
  /** Ink wider than the stroke width, opened (smoother corners). */
  fill: Mask;
  /** Centre lines in mask pixels, y down. */
  lines: Pt[][];
}

export function splitStrokes(mask: Mask, strokePx: number, minFill: number): StrokeSplit {
  const r = Math.max(1, strokePx / 2);
  const inv: Mask = { width: mask.width, height: mask.height, data: mask.data.map((v) => (v ? 0 : 1)) as Uint8Array };
  const eroded: Mask = { width: mask.width, height: mask.height, data: dilateRound(inv, r).data.map((v) => (v ? 0 : 1)) as Uint8Array };
  const fill = dilateRound(eroded, r);
  const residual = new Uint8Array(mask.data.length);
  for (let i = 0; i < residual.length; i += 1) residual[i] = mask.data[i] && !fill.data[i] ? 1 : 0;
  // A stroke is long compared with its width; the fringe left on the corners of a fill is not.
  const strokes = cleanMask({ width: mask.width, height: mask.height, data: residual }, Math.round(strokePx * strokePx * 2), 0);
  return {
    fill: cleanMask(fill, minFill, Math.max(6, Math.round(minFill / 2))),
    lines: centerlines(strokes, Math.round(strokePx * 1.5)),
  };
}
