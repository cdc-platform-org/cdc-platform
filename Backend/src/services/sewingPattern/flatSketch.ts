/**
 * Sewing pattern studio — technical flat sketch (front and back) built from the real middle-size pieces.
 * Exports: flatSketch, flatSketchMarks, primsBox, FlatMarks, FlatOptions.
 *
 * Thin adapter over diagram/: pattern pieces -> PatternDiagramSpec (diagram/derive.ts: closure, hood / collar, pockets,
 * sleeves, cuffs, bands, contours) -> the renderer routed by silhouette (diagram/render.ts) -> validation
 * (diagram/validate.ts, throws outside production when a required garment feature is missing or was not drawn).
 * Callers: the instruction PDF cover (specSheet.ts), the listing flat-lay mockup (mockups.ts) and the step illustrations
 * (stepDiagrams.ts / stepDiagramsKnit.ts), which ask for the bare body so each step can add its own part.
 */
import type { Prim } from './drawing';
import { buildGarmentViews, diagramSpecForPattern, primsBox, type FlatMarks } from './diagram';
import type { PatternSpec } from './types';

export type { FlatMarks };
export { primsBox };

export interface FlatOptions {
  detail?: 'full' | 'body'; // 'body' = torso / legs (+ sleeves) without bands, pockets, hood, closure
}

/** Primitives for one view centred on x = 0 (mm, real size of the middle size). */
export function flatSketch(spec: PatternSpec, view: 'front' | 'back', opts: FlatOptions = {}): Prim[] {
  return flatSketchMarks(spec, view, opts).prims;
}

/** The flat plus its seam lines by name — the step illustrations highlight them (shoulder seam, side seams, hem, ...). */
export function flatSketchMarks(spec: PatternSpec, view: 'front' | 'back', opts: FlatOptions = {}): { prims: Prim[]; marks: FlatMarks } {
  const v = buildGarmentViews(diagramSpecForPattern(spec), { detail: opts.detail ?? 'full' })[view];
  return { prims: v.prims, marks: v.marks };
}
