/**
 * Sewing pattern studio — the front/back view router: picks the renderer from the spec's silhouette (top, bottoms, skirt,
 * apron, bag, hat, scarf; a set stacks its garments as one outfit), validates the result and writes SVG.
 * Exports: buildGarmentViews, renderView, viewsToSvg, primsBox, BuildOptions.
 *
 * There is deliberately no default renderer: an unknown silhouette is a type error, and a renderer whose contour is
 * missing draws nothing, which validate.ts reports ("body" missing) instead of letting a mismatched outline through.
 * Strict mode (default outside production) throws DiagramValidationError; production logs and still returns the views.
 */
import { drawingToSvg, transformPrims, type Prim } from '../drawing';
import { bbox, P } from '../geometry';
import type { Point } from '../types';
import { ViewCanvas } from './draw';
import { renderApron, renderBag, renderHat, renderScarf } from './renderAccessories';
import { renderBottoms, renderSkirt } from './renderBottoms';
import { renderTop } from './renderTop';
import type { DiagramSilhouette, FlatMarks, GarmentView, GarmentViews, PatternDiagramSpec, ViewSide } from './types';
import { DiagramValidationError, validateDiagramSpec, validateViews } from './validate';

type Detail = 'full' | 'body';
type Renderer = (s: PatternDiagramSpec, c: ViewCanvas, detail: Detail) => void;

const RENDERERS: Record<Exclude<DiagramSilhouette, 'set'>, Renderer> = {
  top: renderTop,
  bottoms: renderBottoms,
  skirt: renderSkirt,
  apron: renderApron,
  bag: renderBag,
  hat: renderHat,
  scarf: renderScarf,
};

/** Bounding box of a primitive list (polylines and rectangles; text is ignored). */
export function primsBox(prims: Prim[]) {
  const pts: Point[] = [];
  for (const p of prims) {
    if (p.t === 'poly') pts.push(...p.pts);
    else if (p.t === 'rect') pts.push(P(p.x, p.y), P(p.x + p.w, p.y + p.h));
  }
  return bbox(pts);
}

function renderSet(s: PatternDiagramSpec, view: ViewSide, detail: Detail): GarmentView {
  // The top above, the bottoms below it with a small gap, both on the centre line: it reads as the worn outfit and
  // fits the portrait boxes of the cover and the mockup better than side by side.
  const prims: Prim[] = [];
  const marks: FlatMarks = {};
  const features: string[] = [];
  let nextTop = 0;
  s.parts.forEach((part, i) => {
    const v = renderView(part, view, detail);
    if (!v.prims.length) return;
    const box = primsBox(v.prims);
    const dy = i === 0 ? 0 : nextTop - box.minY;
    prims.push(...transformPrims(v.prims, 1, 0, dy));
    // The first garment keeps plain mark names (the step diagrams look them up); later ones are prefixed.
    for (const [name, lines] of Object.entries(v.marks)) marks[i === 0 ? name : `${part.silhouette}.${name}`] = lines.map((l) => l.map((p) => P(p.x, p.y + dy)));
    features.push(...v.features.map((f) => `${part.silhouette}/${f}`));
    nextTop = box.maxY + dy + box.h * 0.05;
  });
  return { view, prims, marks, features: features.sort() };
}

export function renderView(s: PatternDiagramSpec, view: ViewSide, detail: Detail = 'full'): GarmentView {
  if (s.silhouette === 'set') return renderSet(s, view, detail);
  const c = new ViewCanvas(view);
  RENDERERS[s.silhouette](s, c, detail);
  return c.result();
}

export interface BuildOptions {
  detail?: Detail; // 'body' = torso / legs (+ sleeves) only, for step diagrams that add their own parts
  strict?: boolean; // throw on validation errors; default: everywhere except NODE_ENV=production
}

export function buildGarmentViews(s: PatternDiagramSpec, opts: BuildOptions = {}): GarmentViews {
  const detail = opts.detail ?? 'full';
  const front = renderView(s, 'front', detail);
  const back = renderView(s, 'back', detail);
  const issues = [...validateDiagramSpec(s), ...(detail === 'full' ? validateViews(s, { front, back }) : [])];
  const errors = issues.filter((i) => i.severity === 'error');
  const strict = opts.strict ?? process.env.NODE_ENV !== 'production';
  if (errors.length && strict) throw new DiagramValidationError(s.garmentType, errors);
  if (errors.length) console.warn(`[sewingPattern/diagram] ${s.garmentType} flat sketch: ${errors.map((e) => `${e.code}${e.view ? `@${e.view}` : ''}`).join(', ')}`);
  return { front, back, issues };
}

/** Both views side by side in one SVG (each fitted into a 100 x 140 mm cell) — the golden test format. */
export function viewsToSvg(views: Pick<GarmentViews, 'front' | 'back'>, labels: Record<ViewSide, string> = { front: 'FRONT', back: 'BACK' }): string {
  const cell = { w: 100, h: 140, pad: 8 };
  const prims: Prim[] = [];
  (['front', 'back'] as const).forEach((side, i) => {
    const v = views[side];
    const box = primsBox(v.prims);
    const k = Math.min((cell.w - 2 * cell.pad) / Math.max(box.w, 1), (cell.h - 2 * cell.pad - 8) / Math.max(box.h, 1));
    const cx = i * cell.w + cell.w / 2;
    prims.push(...transformPrims(v.prims, k, cx - ((box.minX + box.maxX) / 2) * k, cell.pad + 8 - box.minY * k));
    prims.push({ t: 'text', x: cx, y: 7, size: 4, text: labels[side], anchor: 'middle', color: '#6b7280', bold: true });
  });
  // Stroke widths / dashes are printed unrounded by drawingToSvg; 3 decimals keep golden files stable across machines.
  return drawingToSvg({ w: cell.w * 2, h: cell.h, prims }).replace(/-?\d+\.\d{4,}/g, (m) => String(Number(Number(m).toFixed(3))));
}
