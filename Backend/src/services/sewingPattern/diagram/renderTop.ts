/**
 * Sewing pattern studio — front/back flat of a TOP (t-shirt, hoodie, sweatshirt, jacket, shirt, vest, dress): the real
 * front or back torso half mirrored, sleeves hung on the real armhole, then every feature the spec declares.
 * Exports: renderTop.
 *
 * The neckline, hood and collar live in topNeck.ts. Front-only features (zip, buttons, front pockets, hood opening) are
 * drawn only on the front; the back view shows the back contour's own (shallower) neckline and the hood's back seam.
 * A missing contour or unreadable landmarks draws nothing — validate.ts reports it; no stand-in silhouette exists.
 */
import { bbox, dist, mirrorX, P } from '../geometry';
import type { Point } from '../types';
import { torsoRuns, type TorsoRuns } from './contours';
import { across, both, circle, DETAIL, FABRIC, last, lerp, line, poly, RIB, ribTicks, rotate, TOPSTITCH, type ViewCanvas } from './draw';
import { collarRise, drawCollar, drawHood, drawNeckFinish } from './topNeck';
import type { PatternDiagramSpec, PocketSpec } from './types';

interface SleeveEnd {
  outer: Point; // hem corner on the shoulder side
  inner: Point; // hem corner on the underarm side
  centre: Point;
  dir: Point; // unit vector down the sleeve
}

const unit = (ang: number) => P(Math.sin(ang), Math.cos(ang));

function drawSleeves(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns): SleeveEnd | null {
  const sl = s.contours.sleeve;
  if (s.sleeves.kind === 'none' || !sl) return null;
  const tip = runs.armhole[0];
  const under = last(runs.armhole);
  const sb = bbox(sl.pts);
  // The cap folds over the shoulder, so the visible sleeve (from the middle of the armhole) is ~82 % of the piece height.
  const length = sb.h * 0.82;
  const bottom = sl.pts.filter((p) => p.y >= sb.maxY - sb.h * 0.02);
  const hemW = Math.max(...bottom.map((p) => p.x)) - Math.min(...bottom.map((p) => p.x));
  // The piece's hem width is the sleeve circumference; laid flat, half of it shows, so half-width = a quarter.
  const hemHalf = Math.min(hemW / 4, dist(tip, under) * 0.45);
  const dir = unit(s.sleeves.kind === 'long' ? 0.5 : 0.95); // long sleeves hang, short sleeves stand out
  const perp = P(-dir.y, dir.x);
  const mid = lerp(tip, under, 0.5);
  const centre = P(mid.x + dir.x * length, mid.y + dir.y * length);
  const outer = P(centre.x - perp.x * hemHalf, centre.y - perp.y * hemHalf);
  const inner = P(centre.x + perp.x * hemHalf, centre.y + perp.y * hemHalf);
  // The sleeve's top edge IS the armhole run, so sleeve and body share the seam exactly.
  c.draw('sleeves', ...both([poly([...runs.armhole, inner, outer], FABRIC)]));
  c.markBoth('sleeveHem', [outer, inner]);
  return { outer, inner, centre, dir };
}

function drawCuffs(s: PatternDiagramSpec, c: ViewCanvas, end: SleeveEnd | null): void {
  if (!end || s.sleeves.cuff === 'none') return;
  const depth = Math.max(s.sleeves.cuffDepthMm, 10);
  const rib = s.sleeves.cuff === 'rib';
  const k = rib ? 0.86 : 0.98; // rib hugs the wrist
  const cc = P(end.centre.x + end.dir.x * depth, end.centre.y + end.dir.y * depth);
  const at = (p: Point) => P(cc.x + (p.x - end.centre.x) * k, cc.y + (p.y - end.centre.y) * k);
  const o2 = at(end.outer);
  const i2 = at(end.inner);
  const right = [poly([end.outer, end.inner, i2, o2], rib ? RIB : FABRIC)];
  if (rib) right.push(...ribTicks([end.outer, end.inner], [o2, i2], 7));
  else right.push(circle(lerp(lerp(end.outer, o2, 0.5), lerp(end.inner, i2, 0.5), 0.2), Math.max(depth * 0.1, 2.5), DETAIL, 10));
  c.draw(`cuffs:${s.sleeves.cuff}`, ...both(right));
}

function drawArmholeBinding(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns): void {
  if (!s.armholeBinding || s.sleeves.kind !== 'none') return;
  const d = Math.max(s.neckDepthMm, 8);
  const inner = runs.armhole.map((p) => P(p.x - d, p.y));
  c.draw('armhole-binding', ...both([poly([...runs.armhole, ...inner.slice().reverse()], FABRIC), line(inner.map((p) => P(p.x + d * 0.5, p.y)), TOPSTITCH)]));
}

function drawHemband(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns): number {
  const hem = across(runs.hem);
  if (!s.hemband) {
    c.draw('hem-stitch', line(hem.map((p) => P(p.x * 0.99, p.y - 8)), TOPSTITCH));
    return 0;
  }
  const d = s.hemband.depthMm;
  const lower = hem.map((p) => P(p.x * 0.96, p.y + d));
  c.draw('hemband', poly([...hem, ...lower.slice().reverse()], RIB), ...ribTicks(hem, lower, 26));
  return d;
}

function drawClosure(s: PatternDiagramSpec, c: ViewCanvas, runs: TorsoRuns, bandDepth: number): void {
  const nd = runs.neck[0].y;
  const hemY = last(runs.hem).y;
  c.mark('centre', [P(0, nd), P(0, hemY)]);
  if (c.view !== 'front') return;
  if (s.closure === 'zip') {
    const top = nd - collarRise(s, runs);
    const bottom = hemY + bandDepth;
    const teeth: Point[] = [];
    for (let y = top + 1, i = 0; y < bottom - 1; y += 2.5, i++) teeth.push(P(i % 2 ? 1.4 : -1.4, y));
    c.draw('zip', line([P(-3, top), P(-3, bottom)], DETAIL), line([P(3, top), P(3, bottom)], DETAIL), line(teeth, { stroke: '#374151', width: 0.3 }), poly([P(-3.5, top + 2), P(3.5, top + 2), P(2.5, top + 14), P(-2.5, top + 14)], { stroke: '#111827', width: 0.4, fill: '#9ca3af' }));
  } else if (s.closure === 'buttons' && s.buttons) {
    const pw = s.buttons.placketWidthMm;
    const top = nd + (s.collar ? 0 : 6);
    const span = hemY - top;
    const prims = pw > 0 ? [poly([P(-pw / 2, nd), P(pw / 2, nd), P(pw / 2, hemY), P(-pw / 2, hemY)], FABRIC), line([P(pw / 2 - 3, nd), P(pw / 2 - 3, hemY)], TOPSTITCH)] : [line([P(0, nd), P(0, hemY)], DETAIL)];
    const r = pw > 0 ? Math.min(Math.max(pw * 0.2, 4), 7) : 5;
    const n = s.buttons.count;
    for (let i = 0; i < n; i++) prims.push(circle(P(0, top + span * (0.04 + (0.88 * i) / Math.max(n - 1, 1))), r, { stroke: '#111827', width: 0.35, fill: '#ffffff' }, 12));
    c.draw('buttons', ...prims);
  }
}

function drawPocket(c: ViewCanvas, p: PocketSpec, runs: TorsoRuns, pts: Point[]): void {
  const hemY = last(runs.hem).y;
  const hx = runs.hem[0].x;
  const bodyH = hemY - bbox(pts).minY;
  if (p.kind === 'kangaroo' || p.kind === 'split-kangaroo') {
    const w = Math.min(p.widthMm, hx * 2 * 0.85);
    const h = Math.min(p.heightMm, bodyH * 0.4);
    const tl = P(w * 0.31, hemY - h);
    const br = P(w / 2, hemY);
    const opening = [tl, br];
    c.markBoth('pocketSides', opening);
    const stitch = line([P(tl.x - 5, tl.y + 3), P(br.x - 5, br.y)], TOPSTITCH);
    if (p.kind === 'kangaroo') c.draw('pocket:kangaroo', poly([mirrorX([tl])[0], tl, br, mirrorX([br])[0]], FABRIC), ...both([stitch]), line([P(-tl.x + 3, tl.y + 5), P(tl.x - 3, tl.y + 5)], TOPSTITCH));
    else c.draw('pocket:split-kangaroo', ...both([poly([P(4, tl.y), tl, br, P(4, hemY)], FABRIC), stitch, line([P(6, tl.y + 5), P(tl.x - 3, tl.y + 5)], TOPSTITCH)]));
  } else if (p.kind === 'welt') {
    const w = Math.min(p.widthMm, hx * 0.55);
    const h = Math.min(Math.max(p.heightMm * 0.18, 12), 26);
    const cx = hx * 0.52;
    const cy = hemY - bodyH * 0.28;
    const rect = rotate([P(cx - w / 2, cy - h / 2), P(cx + w / 2, cy - h / 2), P(cx + w / 2, cy + h / 2), P(cx - w / 2, cy + h / 2)], P(cx, cy), -0.18);
    const prims = [poly(rect, FABRIC), line([rect[0], rect[1]].map((q) => P(q.x, q.y + h * 0.3)), TOPSTITCH)];
    c.draw('pocket:welt', ...(p.count >= 2 ? both(prims) : prims));
  } else if (p.kind === 'breast') {
    // Wearer's left chest = the viewer's right in a front view.
    const tip = runs.armhole[0];
    const under = last(runs.armhole);
    const w = Math.min(p.widthMm, hx * 0.45);
    const h = Math.min(p.heightMm, w * 1.15);
    const cx = hx * 0.48;
    const y0 = tip.y + (under.y - tip.y) * 0.55;
    const shape = [P(cx - w / 2, y0), P(cx + w / 2, y0), P(cx + w / 2, y0 + h * 0.85), P(cx, y0 + h), P(cx - w / 2, y0 + h * 0.85)];
    c.draw('pocket:breast', poly(shape, FABRIC), line([P(cx - w / 2, y0 + 6), P(cx + w / 2, y0 + 6)], TOPSTITCH));
  }
}

export function renderTop(s: PatternDiagramSpec, c: ViewCanvas, detail: 'full' | 'body'): void {
  const body = c.view === 'front' ? s.contours.front : s.contours.back;
  const runs = body ? torsoRuns(body) : null;
  if (!body || !runs) return;
  const outline = body.half ? [...body.pts, ...mirrorX(body.pts).reverse()] : body.pts;
  c.draw('body', poly(outline, FABRIC));
  c.mark('outline', outline);
  for (const name of ['neck', 'shoulder', 'armhole', 'side', 'hem'] as const) c.markBoth(name, runs[name]);
  const end = drawSleeves(s, c, runs);
  if (detail === 'body') {
    c.mark('centre', [P(0, runs.neck[0].y), P(0, last(runs.hem).y)]);
    return;
  }
  drawArmholeBinding(s, c, runs);
  drawCuffs(s, c, end);
  const bandDepth = drawHemband(s, c, runs);
  if (c.view === 'front') for (const p of s.pockets) if (p.placement === 'front') drawPocket(c, p, runs, body.pts);
  drawNeckFinish(s, c, runs);
  drawCollar(s, c, runs);
  drawHood(s, c, runs);
  drawClosure(s, c, runs, bandDepth);
}
