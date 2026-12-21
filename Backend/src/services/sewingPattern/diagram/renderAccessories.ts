/**
 * Sewing pattern studio — front/back flats of the accessories: apron (body + neck strap + waist ties + patch pocket),
 * tote (panel + handles + hidden inner pocket), bucket hat (crown, side band, brim from the real pieces) and scarf.
 * Exports: renderApron, renderBag, renderHat, renderScarf.
 *
 * These replace the old "draw one raw pattern piece" stand-ins (a half-ring brim for the hat, a bare rectangle for the
 * tote): every size comes from the piece it belongs to (strap length, brim width, side band height, pocket size).
 */
import { bbox, curve, mirrorX, P } from '../geometry';
import type { Point } from '../types';
import { sharpestCorner } from './contours';
import { both, DETAIL, FABRIC, last, line, poly, TOPSTITCH, type ViewCanvas } from './draw';
import type { DiagramContour, PatternDiagramSpec } from './types';

const HIDDEN = { stroke: '#9ca3af', width: 0.35, dash: [2, 1.5] };

/** A whole (not mirrored) panel centred on x = 0 with its top on y = 0. */
function centred(c: DiagramContour): Point[] {
  const b = bbox(c.pts);
  return c.pts.map((p) => P(p.x - (b.minX + b.maxX) / 2, p.y - b.minY));
}

/** A strap / handle as a band between two arches: ends at x = +-x0 on y = y0, rising `h`, `w` wide. */
function arch(x0: number, y0: number, h: number, w: number): Point[] {
  const outer = curve(P(-x0 - w / 2, y0), P(-x0 - w / 2, y0 - h * 1.33), P(x0 + w / 2, y0 - h * 1.33), P(x0 + w / 2, y0), 16);
  const ih = Math.max(h - w, h * 0.5);
  const inner = curve(P(x0 - w / 2, y0), P(x0 - w / 2, y0 - ih * 1.33), P(-x0 + w / 2, y0 - ih * 1.33), P(-x0 + w / 2, y0), 16);
  return [...outer, ...inner];
}

export function renderApron(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  const body = s.contours.front;
  if (!body) return;
  const outline = [...body.pts, ...mirrorX(body.pts).reverse()];
  c.draw('body', poly(outline, FABRIC));
  c.mark('outline', outline);
  if (detail === 'body') return;
  const b = bbox(body.pts);
  const topCorner = body.runs?.top ? last(body.runs.top) : body.pts.reduce((a, p) => (p.y < a.y || (p.y === a.y && p.x > a.x) ? p : a));
  const waist = body.runs?.bib ? last(body.runs.bib) : sharpestCorner(body.pts, (p) => p.x > 0 && p.y > b.minY + b.h * 0.15 && p.y < b.maxY - b.h * 0.15) ?? P(b.maxX, b.h * 0.45);
  const neck = s.straps.find((x) => x.kind === 'neck-strap');
  if (neck) c.draw('neck-strap', poly(arch(topCorner.x * 0.8, 0, Math.min(neck.lengthMm * 0.28, b.h * 0.35), Math.max(neck.widthMm * 0.45, 8)), FABRIC));
  const tie = s.straps.find((x) => x.kind === 'waist-tie');
  if (tie) {
    const len = tie.lengthMm * 0.22;
    const w = Math.max(tie.widthMm * 0.45, 8);
    const end = P(waist.x + len * 0.9, waist.y + len * 0.45);
    c.draw('waist-ties', ...both([poly([P(waist.x, waist.y - w / 2), P(end.x, end.y - w / 2), P(end.x, end.y + w / 2), P(waist.x, waist.y + w / 2)], FABRIC)]));
  }
  const pocket = s.pockets.find((p) => p.kind === 'patch');
  if (pocket && c.view === 'front') {
    const w = Math.min(pocket.widthMm, waist.x * 1.4);
    const h = Math.min(pocket.heightMm, (b.maxY - waist.y) * 0.45);
    const y0 = waist.y + (b.maxY - waist.y) * 0.12;
    c.draw('pocket:patch', poly([P(-w / 2, y0), P(w / 2, y0), P(w / 2, y0 + h), P(-w / 2, y0 + h)], FABRIC), line([P(-w / 2, y0 + 8), P(w / 2, y0 + 8)], TOPSTITCH), line([P(0, y0 + 8), P(0, y0 + h)], TOPSTITCH));
  }
}

export function renderBag(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  const panel = s.contours.front;
  if (!panel) return;
  const pts = centred(panel);
  const b = bbox(pts);
  c.draw('body', poly(pts, FABRIC));
  c.mark('outline', pts);
  if (detail === 'body') return;
  c.draw('hem-stitch', line([P(b.minX + 4, 12), P(b.maxX - 4, 12)], TOPSTITCH));
  const handle = s.straps.find((x) => x.kind === 'handle');
  if (handle) {
    const x0 = b.w * 0.22;
    const w = Math.max(handle.widthMm * 0.45, 10);
    // Both ends are sewn to the same panel, so the arch rises by half of what the strap does not span.
    const h = Math.min(Math.max((handle.lengthMm - 2 * x0) / 2, b.w * 0.15), b.w * 0.9);
    // Strap ends sewn onto the panel, each with its stitched box.
    const end = (x: number) => [poly([P(x - w / 2, 0), P(x + w / 2, 0), P(x + w / 2, 4 + w), P(x - w / 2, 4 + w)], FABRIC), poly([P(x - w / 2 + 2, 4), P(x + w / 2 - 2, 4), P(x + w / 2 - 2, 2 + w), P(x - w / 2 + 2, 2 + w)], TOPSTITCH)];
    c.draw('handles', poly(arch(x0, 0, h, w), FABRIC), ...end(-x0), ...end(x0));
  }
  const inner = s.pockets.find((p) => p.kind === 'inner');
  if (inner && c.view === 'front') {
    const w = Math.min(inner.widthMm, b.w * 0.7);
    const h = Math.min(inner.heightMm, b.h * 0.5);
    const y0 = b.h * 0.12;
    c.draw('pocket:inner', poly([P(-w / 2, y0), P(w / 2, y0), P(w / 2, y0 + h), P(-w / 2, y0 + h)], HIDDEN));
  }
}

export function renderHat(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  if (!s.hat) return;
  const r = s.hat.crownRadiusMm;
  const sh = s.hat.sideHeightMm;
  const bw = s.hat.brimWidthMm;
  // Side band seen from the front: a little narrower at the crown seam than at the brim seam.
  const bandPts = [P(-r * 0.86, 0), P(r * 0.86, 0), P(r, sh), P(-r, sh)];
  c.draw('body', poly(bandPts, FABRIC));
  c.mark('outline', bandPts);
  if (detail === 'body') return;
  c.draw('crown', poly(curve(P(-r * 0.86, 0), P(-r * 0.6, -r * 0.18), P(r * 0.6, -r * 0.18), P(r * 0.86, 0), 12), FABRIC));
  const drop = bw * 0.55;
  const lowerEdge = curve(P(r + bw, sh + drop), P(r * 0.5, sh + drop + bw * 0.25), P(-r * 0.5, sh + drop + bw * 0.25), P(-r - bw, sh + drop), 14);
  const rows = [0.3, 0.55, 0.8].map((t) => [P(-(r + bw * t), sh + drop * t), ...curve(P(-(r + bw * t), sh + drop * t), P(-r * 0.5, sh + (drop + bw * 0.25) * t), P(r * 0.5, sh + (drop + bw * 0.25) * t), P(r + bw * t, sh + drop * t), 10).slice(1)]);
  c.draw('brim', poly([P(-r, sh), P(r, sh), ...lowerEdge], FABRIC), ...rows.map((row) => line(row, TOPSTITCH)));
  if (c.view === 'back') c.draw('hat-seam', line([P(0, 0), P(0, sh)], DETAIL));
}

export function renderScarf(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  const panel = s.contours.front;
  if (!panel) return;
  const pts = centred(panel);
  const b = bbox(pts);
  c.draw('body', poly(pts, FABRIC));
  c.mark('outline', pts);
  if (detail === 'body') return;
  c.draw('hem-stitch', line([P(b.minX + 4, 10), P(b.maxX - 4, 10)], TOPSTITCH), line([P(b.minX + 4, b.maxY - 10), P(b.maxX - 4, b.maxY - 10)], TOPSTITCH));
  const tab = s.straps.find((x) => x.kind === 'tab');
  if (tab) {
    const w = Math.min(tab.lengthMm * 0.5, b.w * 0.5);
    const h = Math.max(tab.widthMm * 0.5, 12);
    const y0 = b.maxY - 20 - h;
    c.draw('tab', poly([P(-w / 2, y0), P(w / 2, y0), P(w / 2, y0 + h), P(-w / 2, y0 + h)], { ...FABRIC, fill: '#e5e7eb' }));
  }
}
