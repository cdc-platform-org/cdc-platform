/**
 * Sewing pattern studio — front/back flats of BOTTOMS (trousers, shorts, joggers) and SKIRTS, from the real leg / skirt
 * contours: waistband or casing with elastic and drawstring, in-seam pockets, colour-block side panels, rib ankle cuffs.
 * Exports: renderBottoms, renderSkirt.
 *
 * A leg piece carries a crotch extension that wraps between the legs when worn, so the flat hangs each leg from the
 * centre line: waist centre at x = 0, inseams meeting at the crotch depth, the extension hidden. Front and back views use
 * their own leg piece (the back waist rises at the centre back, the back crotch is deeper).
 */
import { mirrorX, P } from '../geometry';
import type { Point } from '../types';
import { legRuns, skirtRuns } from './contours';
import { across, both, circle, DETAIL, FABRIC, last, line, offsetAlong, poly, RIB, ribTicks, TOPSTITCH, type ViewCanvas } from './draw';
import type { PatternDiagramSpec } from './types';

const PANEL = { stroke: '#111827', width: 0.4, fill: '#e5e7eb' };

function gathers(lower: Point[], upper: Point[], n: number) {
  return ribTicks(lower, upper, n).map((p) => (p.t === 'poly' ? { ...p, style: { stroke: '#9ca3af', width: 0.2, dash: [0.8, 0.6] } } : p));
}

export function renderBottoms(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  const leg = c.view === 'front' ? s.contours.legFront : s.contours.legBack;
  const r = leg ? legRuns(leg) : null;
  if (!leg || !r) return;
  const sx = -r.waist[0].x; // waist centre on the centre line (imported outlines start at the crotch point)
  const sh = (pts: Point[]) => pts.map((p) => P(p.x + sx, p.y));
  const waist = sh(r.waist);
  const side = sh(r.side);
  const hemRaw = sh(r.hem);
  const outerHem = hemRaw[0];
  // The inner hem corner never crosses the centre line (wide legs would overlap): the inseams meet at the crotch depth.
  const innerHem = P(Math.max(last(hemRaw).x, outerHem.x * 0.04), last(hemRaw).y);
  const hem = [outerHem, innerHem];
  const crotch = P(0, r.crotch[0].y);
  const right = [...waist, ...side.slice(1), innerHem, crotch];
  const outline = [...right, ...mirrorX(right).reverse().slice(1, -1)];
  c.draw('body', poly(outline, FABRIC), line([crotch, waist[0]], DETAIL));
  c.mark('outline', outline);
  c.markBoth('waist', waist);
  c.markBoth('side', side);
  c.markBoth('hem', hem);
  c.markBoth('inseam', [innerHem, crotch]);
  c.markBoth('crotch', [crotch, waist[0]]);
  if (detail === 'body') return;

  if (s.sidePanels) {
    const w = Math.min(s.sidePanels.widthMm, outerHem.x * 0.25);
    c.draw('side-panels', ...both([poly([...side, ...side.map((p) => P(p.x - w, p.y)).reverse()], PANEL)]));
  }
  if (c.view === 'front' && s.pockets.some((p) => p.kind === 'in-seam')) {
    const opening = offsetAlong(side, 0.06, 0.3).map((p) => P(p.x - 6, p.y));
    const tack = (p: Point) => line([P(p.x - 4, p.y), P(p.x + 6, p.y)], { stroke: '#111827', width: 0.6 });
    c.markBoth('pocketOpening', opening);
    c.draw('pocket:in-seam', ...both([line(opening, TOPSTITCH), tack(opening[0]), tack(last(opening))]));
  }
  if (s.ankleCuffs) {
    const d = s.ankleCuffs.depthMm;
    const mid = P((outerHem.x + innerHem.x) / 2, outerHem.y);
    const lower = hem.map((p) => P(mid.x + (p.x - mid.x) * 0.9, p.y + d));
    c.draw('ankle-cuffs', ...both([poly([...hem, ...lower.slice().reverse()], RIB), ...ribTicks(hem, lower, 8)]));
  } else {
    c.draw('hem-stitch', ...both([line(hem.map((p) => P(p.x, p.y - 10)), TOPSTITCH)]));
  }
  if (s.waist) {
    const lower = across(waist);
    const d = s.waist.depthMm;
    const upper = lower.map((p) => P(p.x * 0.98, p.y - d));
    c.draw(s.waist.kind === 'waistband' ? 'waistband' : 'waist-casing', poly([...lower, ...upper.slice().reverse()], FABRIC));
    if (s.waist.elastic) c.draw('elastic', ...gathers(lower, upper, 28));
    if (s.waist.drawstring && c.view === 'front') {
      // Two eyelets at the centre front and the cord ends hanging with knots.
      const cy = waist[0].y - d / 2;
      const prims = [circle(P(d * 0.6, cy), Math.max(d * 0.12, 2.5), { stroke: '#111827', width: 0.35, fill: '#ffffff' }, 10)];
      const end = P(d * 1.1, cy + d * 3.2);
      prims.push(line([P(d * 0.6, cy), P(d * 0.75, cy + d * 1.6), end], { stroke: '#111827', width: 0.6 }), circle(end, Math.max(d * 0.12, 2.5), { stroke: '#111827', width: 0.3, fill: '#111827' }, 8));
      c.draw('drawstring', ...both(prims));
    }
  }
}

export function renderSkirt(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  const half = c.view === 'front' ? s.contours.front : s.contours.back;
  const r = half ? skirtRuns(half) : null;
  if (!half || !r) return;
  const outline = [...half.pts, ...mirrorX(half.pts).reverse()];
  c.draw('body', poly(outline, FABRIC));
  c.mark('outline', outline);
  c.markBoth('waist', r.waist);
  c.markBoth('side', r.side);
  c.markBoth('hem', r.hem);
  if (detail === 'body') return;
  c.draw('hem-stitch', line(across(r.hem).map((p) => P(p.x * 0.99, p.y - 10)), TOPSTITCH));
  if (!s.waist) return;
  // Casing: the waist edge turned over the elastic, stitched one casing depth below the edge.
  const top = across(r.waist);
  const stitch = top.map((p) => P(p.x, p.y + s.waist!.depthMm));
  c.draw('waist-casing', line(stitch, TOPSTITCH));
  if (s.waist.elastic) c.draw('elastic', ...gathers(top, stitch, 26));
}
