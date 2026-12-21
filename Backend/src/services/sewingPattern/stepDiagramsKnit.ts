/**
 * Sewing pattern studio — garment-accurate step diagrams for the knitwear set: sweatshirt, joggers and the tracksuit
 * (sweatshirt + joggers). Exports: knitDiagram.
 *
 * Every step is drawn on the pattern's REAL flat sketch (flatSketch.ts, middle size) and shows the part that step adds:
 * rib neckband / cuffs / hem band on the top; waistband with elastic, eyelets and drawstring, in-seam pockets,
 * colour-block side panels and rib ankle cuffs on the joggers. A tracksuit draws its top steps on the sweatshirt flat and
 * its trouser steps on the joggers flat; the final step shows both finished garments side by side.
 * Same visual language as stepDiagrams.ts (shaded right side, red thick dashes = the seam of this step).
 */
import { transformPrims, type Prim, type Style } from './drawing';
import { flatSketchMarks, primsBox } from './flatSketch';
import { P } from './geometry';
import type { PatternSpec, Point } from './types';

type Lang = 'en' | 'ka';
const W = 60; // = DIAGRAM_W / DIAGRAM_H of stepDiagrams.ts (not imported: that module imports this one)
const H = 42;

const RS = '#c7d2fe';
const RS_LINE = '#6366f1';
const RIB = '#e0e7ff';
const PANEL = '#fcd34d';
const STITCH = '#dc2626';
const MUTED = '#6b7280';
const HI: Style = { stroke: STITCH, width: 1, dash: [2.4, 1.2] };

const KNIT = new Set(['sweatshirt', 'joggers', 'tracksuit']);
const TOP_KEYS = new Set(['shoulders', 'neckband', 'sleeves', 'sides', 'cuffs', 'hemBand']);
const LEG_KEYS = new Set(['pocketBags', 'sidePanels', 'crotch', 'trouserSides', 'waistDrawstring', 'ankleCuffs']);

const CAPTION: Record<string, [string, string]> = {
  shoulders: ['shoulder seams', 'მხრის ნაკერები'],
  neckband: ['rib neckband', 'რიბანის ყელის ზოლი'],
  sleeves: ['sleeves into the armholes', 'სახელოები მკლავის ამონაჭერში'],
  sides: ['side and underarm seams', 'გვერდითი ნაკერები'],
  cuffs: ['rib cuffs on the sleeves', 'რიბანის მანჟეტები სახელოებზე'],
  hemBand: ['rib hem band', 'რიბანის ბოლოს ზოლი'],
  pocketBags: ['in-seam side pockets', 'გვერდითი ნაკერის ჯიბეები'],
  sidePanels: ['colour-block side panels', 'გვერდითი ფერადი ზოლები'],
  crotch: ['centre seams and inseams', 'შუა და შიდა ნაკერები'],
  trouserSides: ['outer side seams', 'გარე გვერდითი ნაკერები'],
  waistDrawstring: ['waistband: elastic + drawstring', 'ქამარი: რეზინი და ბაწარი'],
  ankleCuffs: ['rib ankle cuffs', 'რიბანის კოჭის მანჟეტები'],
  pressTop: ['finished sweatshirt', 'მზა სვიტშერტი'],
  pressLegs: ['finished joggers', 'მზა ჯოგერი'],
  pressSet: ['finished tracksuit set', 'მზა სპორტული ორეული'],
};

interface Scene {
  body: Prim[]; // flat coordinates (mm, real middle size)
  hi: Point[][]; // seams of this step, flat coordinates
}

const poly = (pts: Point[], style: Style, closed = false): Prim => ({ t: 'poly', pts, closed, style });
const len = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Point at fraction t (0..1) of a polyline's length. */
function along(line: Point[], t: number): Point {
  const total = line.slice(1).reduce((s, p, i) => s + len(line[i], p), 0);
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 1; i < line.length; i++) {
    const d = len(line[i - 1], line[i]);
    if (target <= d || i === line.length - 1) {
      const f = d ? Math.min(1, target / d) : 0;
      return P(line[i - 1].x + (line[i].x - line[i - 1].x) * f, line[i - 1].y + (line[i].y - line[i - 1].y) * f);
    }
    target -= d;
  }
  return line[line.length - 1];
}
const resample = (line: Point[], n: number) => Array.from({ length: n + 1 }, (_, i) => along(line, i / n));
const segment = (line: Point[], t0: number, t1: number, n = 8) => Array.from({ length: n + 1 }, (_, i) => along(line, t0 + ((t1 - t0) * i) / n));

/** Both mirrored halves of a named seam joined left-to-right (neck, hem, waist across the centre line). */
const across = (lines: Point[][] | undefined): Point[] => (lines ?? []).flat().slice().sort((a, b) => a.x - b.x);

/** A rib band glued to `line`, `depth` mm deep in direction (dx, dy), with knit ribs drawn across it. */
function ribBand(line: Point[], dx: number, dy: number, depth: number, fill = RIB): Prim[] {
  if (line.length < 2) return [];
  const off = line.map((p) => P(p.x + dx * depth, p.y + dy * depth));
  const out: Prim[] = [poly([...line, ...off.slice().reverse()], { stroke: RS_LINE, width: 0.3, fill }, true)];
  for (const p of resample(line, 14).slice(1, -1)) out.push(poly([p, P(p.x + dx * depth, p.y + dy * depth)], { stroke: RS_LINE, width: 0.15 }));
  return out;
}

function tinted(spec: PatternSpec): { body: Prim[]; marks: Record<string, Point[][]> } {
  // The bare body: every step below draws the part it adds (bands, cuffs, waistband) itself.
  const { prims, marks } = flatSketchMarks(spec, 'front', { detail: 'body' });
  const body = prims.map((p): Prim => (p.t === 'poly' && p.style.fill ? { ...p, style: { ...p.style, fill: RS, stroke: RS_LINE, width: 0.6 } } : p));
  return { body, marks };
}

function topScene(spec: PatternSpec, key: string): Scene {
  const { body, marks } = tinted({ ...spec, garment: 'sweatshirt' });
  const h = primsBox(body).h;
  const finished = key === 'press';
  const hi: Point[][] = [];
  const neck = across(marks.neck);
  if (key === 'neckband' || finished) body.push(...ribBand(neck, 0, -1, h * 0.045)); // band rises from the neckline
  if (key === 'hemBand' || finished) body.push(...ribBand(across(marks.hem), 0, 1, h * 0.09));
  if (key === 'cuffs' || finished) {
    for (const [a, b] of marks.sleeveHem ?? []) {
      // Cuff continues the sleeve: outward normal of the sleeve hem (away from the body, i.e. downward).
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const n = Math.hypot(nx, ny) || 1;
      nx /= n;
      ny /= n;
      if (ny < 0) [nx, ny] = [-nx, -ny];
      body.push(...ribBand([a, b], nx, ny, h * 0.09));
    }
  }
  const seam: Record<string, string[]> = { shoulders: ['shoulder'], neckband: ['neck'], sleeves: ['armhole'], sides: ['side'], cuffs: ['sleeveHem'], hemBand: ['hem'] };
  for (const name of seam[key] ?? []) hi.push(...(marks[name] ?? []));
  return { body, hi };
}

function legScene(spec: PatternSpec, key: string): Scene {
  const { body, marks } = tinted({ ...spec, garment: 'joggers' });
  const box = primsBox(body);
  const h = box.h;
  const w = box.w;
  const finished = key === 'press';
  const hi: Point[][] = [];
  const sides = marks.side ?? [];
  // Waistband with elastic, two eyelets at the centre front and a drawstring with knotted ends.
  if (key === 'waistDrawstring' || finished) {
    const waist = across(marks.waist);
    const band = h * 0.07;
    body.push(poly([...waist, ...waist.map((p) => P(p.x, p.y - band)).reverse()], { stroke: RS_LINE, width: 0.3, fill: RIB }, true));
    const cy = Math.min(...waist.map((p) => p.y)) - band / 2;
    if (!finished) {
      const x0 = waist[0].x;
      const x1 = waist[waist.length - 1].x;
      const zig = Array.from({ length: 17 }, (_, i) => P(x0 + ((x1 - x0) * (i + 0.5)) / 17.5, cy + (i % 2 ? band * 0.22 : -band * 0.22)));
      body.push(poly(zig, { stroke: '#16a34a', width: 0.5 }));
    }
    for (const s of [-1, 1]) {
      const ex = s * band * 0.6;
      body.push(poly(Array.from({ length: 12 }, (_, i) => P(ex + band * 0.18 * Math.cos((i / 12) * 2 * Math.PI), cy + band * 0.18 * Math.sin((i / 12) * 2 * Math.PI))), { stroke: '#111827', width: 0.25, fill: '#ffffff' }, true));
      const end = P(ex + s * w * 0.06, cy + h * 0.17);
      body.push(poly([P(ex, cy), P(ex + s * w * 0.015, cy + h * 0.08), end], { stroke: '#111827', width: 0.6 }));
      body.push(poly(Array.from({ length: 10 }, (_, i) => P(end.x + h * 0.012 * Math.cos((i / 10) * 2 * Math.PI), end.y + h * 0.012 * Math.sin((i / 10) * 2 * Math.PI))), { stroke: '#111827', width: 0.3, fill: '#111827' }, true));
    }
    if (!finished) hi.push(...(marks.waist ?? []));
  }
  if (key === 'ankleCuffs' || finished) {
    for (const hem of marks.hem ?? []) body.push(...ribBand(hem.slice().sort((a, b) => a.x - b.x), 0, 1, h * 0.06));
    if (!finished) hi.push(...(marks.hem ?? []));
  }
  if (key === 'sidePanels') {
    // A contrast strip along each outer side seam (the side seam is the outer edge of each leg; inward = towards x = 0).
    for (const side of sides) {
      const inward = Math.sign(side.reduce((s, p) => s + p.x, 0)) * -1 || -1;
      const off = side.map((p) => P(p.x + inward * w * 0.045, p.y));
      body.push(poly([...side, ...off.slice().reverse()], { stroke: '#b45309', width: 0.3, fill: PANEL }, true));
      hi.push(side, off);
    }
  }
  if (key === 'pocketBags' || finished) {
    for (const side of sides) {
      const opening = segment(side, 0.05, 0.3);
      const inward = Math.sign(side.reduce((s, p) => s + p.x, 0)) * -1 || -1;
      const depth = w * 0.13;
      if (!finished) {
        // The pocket bag hangs inside the leg behind the opening (dashed = hidden).
        const bag = [...opening, P(opening[opening.length - 1].x + inward * depth, opening[opening.length - 1].y + h * 0.03), P(opening[0].x + inward * depth, opening[0].y)];
        body.push(poly(bag, { stroke: MUTED, width: 0.35, dash: [1, 0.8], fill: '#eef2ff' }, true));
        hi.push(opening);
      } else body.push(poly(opening, { stroke: '#111827', width: 0.5 }));
    }
  }
  const seam: Record<string, string[]> = { crotch: ['crotch', 'inseam'], trouserSides: ['side'] };
  for (const name of seam[key] ?? []) hi.push(...(marks[name] ?? []));
  return { body, hi };
}

/** Scales a scene into a frame (x, y, w, h in diagram mm) and draws the step's seams on top, unscaled. */
function fit(scene: Scene, fx: number, fy: number, fw: number, fh: number): Prim[] {
  const pts = [...scene.body.flatMap((p) => (p.t === 'poly' ? p.pts : [])), ...scene.hi.flat()];
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  const k = Math.min(fw / Math.max(maxX - minX, 1), fh / Math.max(maxY - minY, 1));
  const dx = fx + fw / 2 - ((minX + maxX) / 2) * k;
  const dy = fy + fh / 2 - ((minY + maxY) / 2) * k;
  const out = transformPrims(scene.body, k, dx, dy);
  for (const line of scene.hi) if (line.length > 1) out.push(poly(line.map((q) => P(q.x * k + dx, q.y * k + dy)), HI));
  return out;
}

const caption = (key: string, lang: Lang): Prim => ({ t: 'text', x: W / 2, y: H - 1, size: 2.3, text: CAPTION[key][lang === 'ka' ? 1 : 0], anchor: 'middle', color: MUTED });
const tick = (): Prim => poly([P(49, 6), P(52, 10), P(57, 3)], { stroke: '#16a34a', width: 1.2 });

/** The diagram of one step for the knitwear set, or null when the generic diagram of stepDiagrams.ts applies. */
export function knitDiagram(key: string, spec: PatternSpec, lang: Lang = 'en'): Prim[] | null {
  if (!KNIT.has(spec.garment)) return null;
  const g = spec.garment;
  if (key === 'press') {
    if (g === 'tracksuit') return [...fit(topScene(spec, 'press'), 2, 2, 27, 35), ...fit(legScene(spec, 'press'), 31, 2, 27, 35), caption('pressSet', lang), tick()];
    const top = g === 'sweatshirt';
    return [...fit(top ? topScene(spec, 'press') : legScene(spec, 'press'), 3, 2, 54, 35), caption(top ? 'pressTop' : 'pressLegs', lang), tick()];
  }
  if (TOP_KEYS.has(key) && g !== 'joggers') return [...fit(topScene(spec, key), 3, 1.5, 54, 35.5), caption(key, lang)];
  if (LEG_KEYS.has(key) && g !== 'sweatshirt') return [...fit(legScene(spec, key), 3, 1.5, 54, 35.5), caption(key, lang)];
  return null;
}
