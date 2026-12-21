/**
 * Sewing pattern studio — piece contours for the technical flats: build them from block edges or from imported DXF/SVG
 * outlines, and split them into named runs (neck, shoulder, armhole, side, hem, centre / waist, inseam, crotch).
 * Exports: contourFromEdges, contourFromPoints, torsoRuns, legRuns, skirtRuns, sharpestCorner, TorsoRuns, LegRuns,
 * SkirtRuns.
 *
 * Block pieces carry their runs exactly (edge order is fixed by blocks.ts). An imported outline has no edge metadata, so
 * the runs come from landmarks: extreme points (neck point = topmost, hem corners = bottommost) plus the two sharp corners
 * between the neck point and the hem (shoulder tip, underarm). A contour whose landmarks cannot be found returns null and
 * validate.ts reports it — the renderers never substitute a stand-in silhouette.
 */
import { bbox, flatten, polygonArea, P } from '../geometry';
import type { OutlineEdge, Point } from '../types';
import type { DiagramContour, RunName } from './types';

export interface TorsoRuns {
  neck: Point[]; // centre front/back neck -> neck point
  shoulder: Point[]; // neck point -> shoulder tip
  armhole: Point[]; // shoulder tip -> underarm
  side: Point[]; // underarm -> hem side corner
  hem: Point[]; // hem side corner -> centre hem
  centre: Point[]; // centre hem -> centre neck
}

export interface LegRuns {
  waist: Point[]; // centre waist -> side waist
  side: Point[]; // side waist -> outer hem corner
  hem: Point[]; // outer hem corner -> inner hem corner
  inseam: Point[]; // inner hem corner -> crotch point
  crotch: Point[]; // crotch point -> centre waist
}

export interface SkirtRuns {
  waist: Point[];
  side: Point[];
  hem: Point[];
  centre: Point[];
}

// Edge order of the block pieces (blocks.ts / blocksMore.ts).
const EDGE_NAMES: Record<string, RunName[]> = {
  torso: ['neck', 'shoulder', 'armhole', 'side', 'hem', 'centre'],
  leg: ['waist', 'side', 'hem', 'inseam', 'crotch'],
  skirt: ['waist', 'side', 'hem', 'centre'],
  apron: ['top', 'bib', 'side', 'hem', 'centre'],
};

/** A block piece: exact runs when the edge count matches the known layout, landmarks otherwise. */
export function contourFromEdges(edges: OutlineEdge[], layout: keyof typeof EDGE_NAMES | 'panel', half: boolean): DiagramContour {
  const { pts } = flatten(edges);
  const names = layout === 'panel' ? null : EDGE_NAMES[layout];
  if (!names || names.length !== edges.length) return { pts, half, source: 'block' };
  const runs: Partial<Record<RunName, Point[]>> = {};
  edges.forEach((e, i) => (runs[names[i]] = e.pts));
  return { pts, half, source: 'block', runs };
}

/**
 * An imported outline (DXF polyline / SVG path, already in mm, y down). It is turned clockwise and moved so a half piece
 * has its centre line on x = 0 and every piece has its top on y = 0 — the frame the renderers expect.
 */
export function contourFromPoints(raw: Point[], opts: { half: boolean; source: 'dxf' | 'svg' }): DiagramContour {
  const pts = polygonArea(raw) < 0 ? raw.slice().reverse() : raw.slice();
  const b = bbox(pts);
  const dx = opts.half ? -b.minX : -(b.minX + b.maxX) / 2;
  return { pts: pts.map((p) => P(p.x + dx, p.y - b.minY)), half: opts.half, source: opts.source };
}

// ---- polygon walking -------------------------------------------------------------------------------------------------------
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/** Points from index i to j inclusive, walking forward around the closed polygon. */
function walk(pts: Point[], i: number, j: number): Point[] {
  const out: Point[] = [];
  const n = pts.length;
  for (let k = i; ; k = (k + 1) % n) {
    out.push(pts[k]);
    if (k === j || out.length > n) break;
  }
  return out;
}

/** Turning angle at vertex i (0 = straight on, PI = full reversal). */
function turn(pts: Point[], i: number): number {
  const n = pts.length;
  const a = pts[(i + n - 1) % n];
  const b = pts[i];
  const c = pts[(i + 1) % n];
  const a1 = Math.atan2(b.y - a.y, b.x - a.x);
  const a2 = Math.atan2(c.y - b.y, c.x - b.x);
  let d = Math.abs(a2 - a1);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
}

/** Index of the point minimising `score` among those passing `keep`. */
function pick(pts: Point[], keep: (p: Point) => boolean, score: (p: Point) => number): number {
  let best = -1;
  pts.forEach((p, i) => {
    if (keep(p) && (best < 0 || score(p) < score(pts[best]))) best = i;
  });
  return best;
}

/** True when indices appear in this cyclic (clockwise) order. */
function inOrder(n: number, idx: number[]): boolean {
  const rel = idx.map((v) => (v - idx[0] + n) % n);
  return rel.every((v, k) => k === 0 || v > rel[k - 1]);
}

const CORNER = 0.5; // rad (~29 deg): sampled curves turn far less per vertex, real corners far more

/** The sharpest corner among the points passing `keep` (imported outlines without named runs: apron waist corner). */
export function sharpestCorner(pts: Point[], keep: (p: Point) => boolean): Point | null {
  let best = -1;
  pts.forEach((p, i) => {
    if (keep(p) && (best < 0 || turn(pts, i) > turn(pts, best))) best = i;
  });
  return best < 0 ? null : pts[best];
}

// ---- torso -----------------------------------------------------------------------------------------------------------------
export function torsoRuns(c: DiagramContour): TorsoRuns | null {
  const r = c.runs;
  if (r?.neck && r.shoulder && r.armhole && r.side && r.hem && r.centre) return { neck: r.neck, shoulder: r.shoulder, armhole: r.armhole, side: r.side, hem: r.hem, centre: r.centre };
  const pts = c.pts;
  const b = bbox(pts);
  const tol = Math.max(1, b.w * 0.01);
  const neckC = pick(pts, (p) => near(p.x, b.minX, tol), (p) => p.y);
  const hemC = pick(pts, (p) => near(p.x, b.minX, tol), (p) => -p.y);
  const neckP = pick(pts, () => true, (p) => p.y * 1e3 + p.x);
  const hemS = pick(pts, (p) => near(p.y, b.maxY, tol), (p) => -p.x);
  if ([neckC, hemC, neckP, hemS].some((i) => i < 0) || neckC === neckP) return null;
  const between = walk(pts, neckP, hemS).slice(1, -1);
  const corners = between.map((p) => pts.indexOf(p)).filter((i) => turn(pts, i) > CORNER);
  if (corners.length < 2) return null;
  const [tip, under] = corners;
  if (!inOrder(pts.length, [neckC, neckP, tip, under, hemS, hemC])) return null;
  return {
    neck: walk(pts, neckC, neckP),
    shoulder: walk(pts, neckP, tip),
    armhole: walk(pts, tip, under),
    side: walk(pts, under, hemS),
    hem: walk(pts, hemS, hemC),
    centre: walk(pts, hemC, neckC),
  };
}

// ---- trouser leg -----------------------------------------------------------------------------------------------------------
export function legRuns(c: DiagramContour): LegRuns | null {
  const r = c.runs;
  if (r?.waist && r.side && r.hem && r.inseam && r.crotch) return { waist: r.waist, side: r.side, hem: r.hem, inseam: r.inseam, crotch: r.crotch };
  const pts = c.pts;
  const b = bbox(pts);
  const band = b.h * 0.05;
  const crotchP = pick(pts, () => true, (p) => p.x * 1e3 + p.y); // the crotch extension reaches furthest past the centre
  const waistC = pick(pts, (p) => p.y <= b.minY + band && p.x > b.minX + b.w * 0.05, (p) => p.x);
  const waistS = pick(pts, (p) => p.y <= b.minY + band, (p) => -p.x);
  const hemO = pick(pts, (p) => p.y >= b.maxY - band * 0.4, (p) => -p.x);
  const hemI = pick(pts, (p) => p.y >= b.maxY - band * 0.4, (p) => p.x);
  const idx = [waistC, waistS, hemO, hemI, crotchP];
  if (idx.some((i) => i < 0) || new Set(idx).size < 5 || !inOrder(pts.length, idx)) return null;
  return { waist: walk(pts, waistC, waistS), side: walk(pts, waistS, hemO), hem: walk(pts, hemO, hemI), inseam: walk(pts, hemI, crotchP), crotch: walk(pts, crotchP, waistC) };
}

// ---- skirt half ------------------------------------------------------------------------------------------------------------
export function skirtRuns(c: DiagramContour): SkirtRuns | null {
  const r = c.runs;
  if (r?.waist && r.side && r.hem && r.centre) return { waist: r.waist, side: r.side, hem: r.hem, centre: r.centre };
  const pts = c.pts;
  const b = bbox(pts);
  const band = b.h * 0.03;
  const wc = pick(pts, (p) => p.y <= b.minY + band, (p) => p.x);
  const ws = pick(pts, (p) => p.y <= b.minY + band, (p) => -p.x);
  const hs = pick(pts, (p) => p.y >= b.maxY - band, (p) => -p.x);
  const hc = pick(pts, (p) => p.y >= b.maxY - band, (p) => p.x);
  const idx = [wc, ws, hs, hc];
  if (idx.some((i) => i < 0) || new Set(idx).size < 4 || !inOrder(pts.length, idx)) return null;
  return { waist: walk(pts, wc, ws), side: walk(pts, ws, hs), hem: walk(pts, hs, hc), centre: walk(pts, hc, wc) };
}
