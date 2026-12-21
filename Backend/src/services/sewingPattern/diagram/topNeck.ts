/**
 * Sewing pattern studio — what sits on a top's neckline in the front/back flats: hood, stand or shirt collar, rib
 * neckband / binding, facing topstitch.
 * Exports: drawHood, drawCollar, drawNeckFinish, collarRise.
 *
 * All sizes come from the pattern: the hood from the hood side piece (height x depth, 2 panels = centre-back seam), the
 * collar from the collar / collar-stand pieces, the bands from their piece widths. The hood's lower edge IS the garment's
 * real front / back neckline, so the hood sits exactly on the body drawn from the same contour.
 */
import { curve, mirrorX, P } from '../geometry';
import type { Point } from '../types';
import type { TorsoRuns } from './contours';
import { across, both, DETAIL, FABRIC, INSIDE, last, line, poly, RIB, ribTicks, TOPSTITCH, type ViewCanvas } from './draw';
import type { PatternDiagramSpec } from './types';

/** How far the collar rises above the centre neck (the zip runs up to its top edge). */
export function collarRise(s: PatternDiagramSpec, runs: TorsoRuns): number {
  if (!s.collar) return 0;
  const nw = last(runs.neck).x;
  return s.collar.kind === 'stand' ? Math.min(s.collar.heightMm, nw) : s.collar.standMm * 0.8;
}

export function drawHood(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns): void {
  if (!s.hood) return;
  const np = last(runs.neck); // neck point on the shoulder line
  const nd = runs.neck[0].y; // centre neck depth of THIS view (deep in front, shallow at the back)
  // Worn and laid flat, the hood rises ~78 % of the side piece above the shoulders and is half its depth wide each side.
  const H = s.hood.heightMm * 0.78;
  const HW = Math.max(s.hood.depthMm * 0.5, np.x * 1.35);
  const outerR = [...curve(np, P(HW, -H * 0.05), P(HW * 1.04, -H * 0.3), P(HW, -H * 0.5), 8), ...curve(P(HW, -H * 0.5), P(HW * 0.97, -H * 0.82), P(HW * 0.55, -H), P(0, -H), 8).slice(1)];
  const neckline = across(runs.neck); // left neck point -> centre -> right neck point
  const outer = [...mirrorX(outerR), ...outerR.slice().reverse().slice(1), ...neckline.slice().reverse().slice(1, -1)];
  c.draw('hood', poly(outer, FABRIC));
  if (c.view === 'front') {
    // Face opening: the hood's front edges meet at the centre front neck (on a zip front, where the zip ends).
    const openR = [...curve(P(0, nd), P(HW * 0.35, nd - H * 0.02), P(HW * 0.68, -H * 0.3), P(HW * 0.62, -H * 0.6), 8), ...curve(P(HW * 0.62, -H * 0.6), P(HW * 0.56, -H * 0.78), P(HW * 0.3, -H * 0.86), P(0, -H * 0.86), 6).slice(1)];
    const opening = [...openR, ...mirrorX(openR).reverse().slice(1, -1)];
    c.draw('hood-opening', poly(opening, INSIDE), ...both([line(openR.map((p) => P(p.x + 5, p.y)), TOPSTITCH)]));
  } else if (s.hood.panels >= 2) {
    c.draw('hood-seam', line([P(0, -H), P(0, nd)], DETAIL));
  }
}

export function drawCollar(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns): void {
  if (!s.collar) return;
  const nw = last(runs.neck).x;
  const nd = runs.neck[0].y;
  const neckline = across(runs.neck);
  const rise = collarRise(s, runs);
  const standBand = (h: number, flare: number) => {
    const upper = neckline.map((p) => P(p.x * flare, p.y - h));
    return poly([...neckline, ...upper.reverse()], FABRIC);
  };
  if (s.collar.kind === 'stand') {
    c.draw('collar:stand', standBand(rise, 1.08), line(neckline.map((p) => P(p.x * 1.04, p.y - rise * 0.15)), TOPSTITCH));
    return;
  }
  // Shirt collar: a stand all round the neck, the collar falling over it with points on the chest.
  const ch = s.collar.heightMm;
  if (c.view === 'front') {
    const wing = [P(nw * 0.1, nd - rise * 0.5), P(nw * 1.02, -rise), P(nw * 1.3, ch * 0.35), P(nw * 0.55, nd + ch * 0.5)];
    c.draw('collar:shirt', standBand(rise, 1.02), ...both([poly(wing, FABRIC), line([wing[2], wing[3]].map((p) => P(p.x - 2.5, p.y - 2.5)), TOPSTITCH)]));
  } else {
    const fall = [P(-nw * 1.02, -rise), P(nw * 1.02, -rise), P(nw * 1.3, ch * 0.35), P(-nw * 1.3, ch * 0.35)];
    c.draw('collar:shirt', standBand(rise, 1.02), poly(fall, FABRIC), line([P(-nw * 1.26, ch * 0.3), P(nw * 1.26, ch * 0.3)], TOPSTITCH));
  }
}

/**
 * Every point moved `d` straight towards `ref`, a point inside the neck opening. A band deeper than the neckline's
 * tightest radius would fold over itself with a normal offset; a radial inset cannot.
 */
function insetTowards(run: Point[], ref: Point, d: number): Point[] {
  return run.map((p) => {
    const len = Math.hypot(ref.x - p.x, ref.y - p.y) || 1;
    return P(p.x + ((ref.x - p.x) / len) * d, p.y + ((ref.y - p.y) / len) * d);
  });
}

export function drawNeckFinish(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns): void {
  if (s.hood || s.collar) return; // the hood / collar is sewn into the neckline instead
  const neckline = across(runs.neck);
  if (s.neckFinish === 'rib-band' || s.neckFinish === 'binding') {
    const depth = Math.max(s.neckDepthMm, 6);
    // Reference point above the centre neck by 1.2 neck widths: inward at the shoulders, straight up at the centre,
    // for the deep front neckline and the shallow back one alike.
    const upper = insetTowards(neckline, P(0, runs.neck[0].y - last(runs.neck).x * 1.2), depth);
    const ticks = s.neckFinish === 'rib-band' ? ribTicks(neckline, upper, 18) : [];
    c.draw(`neck:${s.neckFinish}`, poly([...neckline, ...upper.slice().reverse()], RIB), ...ticks);
  } else if (s.neckFinish === 'facing' && c.view === 'front') {
    // A facing is inside: only its topstitching shows, along the neckline and down the front edges.
    const inset = (pts: Point[]) => pts.map((p) => P(p.x + 6, p.y + 6));
    c.draw('neck:facing', ...both([line(inset([...runs.neck.slice().reverse(), ...runs.centre.slice().reverse()]), TOPSTITCH)]));
  }
}
