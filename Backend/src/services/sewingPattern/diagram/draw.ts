/**
 * Sewing pattern studio — drawing kit shared by the front/back flat renderers: styles, the ViewCanvas that records what
 * was drawn (feature tags + named seam marks), and small vector helpers (bands, rib ticks, buttons, rotation).
 * Exports: OUTLINE, FABRIC, RIB, INSIDE, TOPSTITCH, DETAIL, ViewCanvas, poly, line, across, band, ribTicks, circle,
 * rotate, lerp, sample, offsetAlong, both, last.
 *
 * Every renderer draws through ViewCanvas.draw(feature, ...) so validate.ts can compare the drawn features with the ones
 * the PatternDiagramSpec declares — a feature that silently fails to draw is a test failure, not a quiet omission.
 */
import type { Prim, Style } from '../drawing';
import { mirrorX, P } from '../geometry';
import type { Point } from '../types';
import type { FlatMarks, GarmentView, ViewSide } from './types';

export const OUTLINE: Style = { stroke: '#111827', width: 0.5 };
export const FABRIC: Style = { ...OUTLINE, fill: '#f9fafb' };
export const RIB: Style = { ...OUTLINE, fill: '#eef2f7' };
export const INSIDE: Style = { ...OUTLINE, fill: '#d1d5db' }; // inside of a hood, lining
export const TOPSTITCH: Style = { stroke: '#6b7280', width: 0.35, dash: [1.6, 1] };
export const DETAIL: Style = { stroke: '#111827', width: 0.35 };

export class ViewCanvas {
  readonly prims: Prim[] = [];
  readonly marks: FlatMarks = {};
  private readonly tags = new Set<string>();

  constructor(readonly view: ViewSide) {}

  /** Draws primitives as one named feature (the tag validate.ts checks). */
  draw(feature: string, ...prims: Prim[]): void {
    if (!prims.length) return;
    this.tags.add(feature);
    this.prims.push(...prims);
  }

  mark(name: string, ...lines: Point[][]): void {
    const keep = lines.filter((l) => l.length > 1);
    if (keep.length) this.marks[name] = [...(this.marks[name] ?? []), ...keep];
  }

  /** A run of the right half and its mirror on the left half. */
  markBoth(name: string, run: Point[]): void {
    this.mark(name, run, mirrorX(run));
  }

  result(): GarmentView {
    return { view: this.view, prims: this.prims, marks: this.marks, features: [...this.tags].sort() };
  }
}

export const poly = (pts: Point[], style: Style, closed = true): Prim => ({ t: 'poly', pts, closed, style });
export const line = (pts: Point[], style: Style = DETAIL): Prim => ({ t: 'poly', pts, closed: false, style });
export const lerp = (a: Point, b: Point, t: number): Point => P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);

/** A right-half run joined with its mirror across the centre line, left to right (neckline, hem, waist). */
export function across(rightRun: Point[]): Point[] {
  const r = rightRun[0].x <= rightRun[rightRun.length - 1].x ? rightRun : rightRun.slice().reverse(); // centre -> side
  return [...mirrorX(r).reverse(), ...r.slice(1)];
}

/** Closed band between a run and the same run moved by (dx, dy) * depth. */
export function band(run: Point[], dx: number, dy: number, depth: number): Point[] {
  return [...run, ...run.map((p) => P(p.x + dx * depth, p.y + dy * depth)).reverse()];
}

/** Knit ribs: n short strokes between two runs sampled at the same parameter. */
export function ribTicks(a: Point[], b: Point[], n: number): Prim[] {
  const out: Prim[] = [];
  for (let i = 1; i < n; i++) out.push(line([sample(a, i / n), sample(b, i / n)], { stroke: '#9ca3af', width: 0.25 }));
  return out;
}

/** Point at fraction t of a polyline's length. */
export function sample(run: Point[], t: number): Point {
  const seg = run.slice(1).map((p, i) => Math.hypot(p.x - run[i].x, p.y - run[i].y));
  let target = Math.max(0, Math.min(1, t)) * seg.reduce((s, v) => s + v, 0);
  for (let i = 0; i < seg.length; i++) {
    if (target <= seg[i] || i === seg.length - 1) return lerp(run[i], run[i + 1], seg[i] ? Math.min(1, target / seg[i]) : 0);
    target -= seg[i];
  }
  return run[run.length - 1];
}

/** The part of a polyline between fractions t0 and t1 of its length. */
export function offsetAlong(run: Point[], t0: number, t1: number, n = 6): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => sample(run, t0 + ((t1 - t0) * i) / n));
}

export function circle(c: Point, r: number, style: Style, n = 16): Prim {
  return poly(Array.from({ length: n }, (_, i) => P(c.x + r * Math.cos((i / n) * 2 * Math.PI), c.y + r * Math.sin((i / n) * 2 * Math.PI))), style);
}

/** The primitives and their mirror image across the centre line (symmetric features: sleeves, cuffs, pockets). */
export function both(prims: Prim[]): Prim[] {
  return [...prims, ...prims.map((p): Prim => (p.t === 'poly' ? { ...p, pts: mirrorX(p.pts) } : p.t === 'rect' ? { ...p, x: -p.x - p.w } : { ...p, x: -p.x }))];
}

export const last = <T>(a: T[]): T => a[a.length - 1];

export function rotate(pts: Point[], c: Point, ang: number): Point[] {
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  return pts.map((p) => P(c.x + (p.x - c.x) * cs - (p.y - c.y) * sn, c.y + (p.x - c.x) * sn + (p.y - c.y) * cs));
}
