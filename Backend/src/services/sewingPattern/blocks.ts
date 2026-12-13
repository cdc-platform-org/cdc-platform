/**
 * Sewing pattern studio — parametric garment blocks. One builder per garment returns the pieces for ONE size.
 * Exports: CORE_BUILDERS (the basic garments) and the shared helpers mm, edge, rect, sleeve, torsoPieces.
 * More garments live in blocksMore.ts; garments.ts joins both into buildPieces.
 *
 * The blocks are simplified commercial-style blocks (relaxed fit, sensible ease) — the admin checks the printed test
 * square and a toile before selling. Every piece is drawn around a fixed origin (fold/neck point at 0,0) so the
 * sizes nest when overlaid. Allowances are NOT in the outlines: edges are tagged seam/hem/fold and geometry.ts adds them.
 */
import { curve, line, P } from './geometry';
import type { GarmentType, OutlineEdge, PieceDef, Point, SizeDef } from './types';

export const mm = (cm: number) => cm * 10;
export const edge = (pts: Point[], kind: OutlineEdge['kind']): OutlineEdge => ({ pts, kind });

export interface TorsoOpts {
  ease: number; // cm added to chest
  length: number; // mm, nape (neck point) to hem
  sleeveless: boolean;
  waist?: boolean; // dress: nip in at the natural waist, flare below
  flare?: number; // mm per side at the hem (A-line)
  frontNeckDepth: number; // mm
  backNeckDepth: number;
  neckExtra?: number; // mm added to neck half-width
  openFront?: boolean; // hoodie zip: centre front is a seam, not a fold
}

// The shared torso: half a front or back (centre on the fold or the zip edge).
function torso(sz: SizeDef, o: TorsoOpts, back: boolean): { edges: OutlineEdge[]; underarm: Point; tip: Point; neckW: number; armholeDepth: number; half: number } {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const half = mm((m.chest + o.ease) / 4);
  const neckW = mm(m.neck / 6) + (o.neckExtra ?? mm(0.5));
  const slope = mm(kid ? 2.5 : 4);
  const shoulderLen = mm(m.shoulder);
  const run = Math.sqrt(Math.max(shoulderLen ** 2 - slope ** 2, 1));
  const tip = P(Math.min(neckW + run, half - mm(1.5)), slope);
  const armholeDepth = mm(m.chest / 6 + (kid ? 1.5 : 3)) + (o.sleeveless ? mm(1) : 0);
  const underarm = P(half, slope + armholeDepth);
  const neckDepth = back ? o.backNeckDepth : o.frontNeckDepth;

  const neck = curve(P(0, neckDepth), P(neckW * 0.2, neckDepth), P(neckW, neckDepth * 0.45), P(neckW, 0), 12);
  const shoulder = line(P(neckW, 0), tip);
  const span = underarm.x - tip.x;
  const armhole = curve(tip, P(tip.x - span * 0.1, tip.y + armholeDepth * 0.45), P(underarm.x - span * 0.6, underarm.y - armholeDepth * 0.08), underarm, 14);
  const hemY = o.length;
  let side: Point[];
  if (o.waist) {
    const waistY = mm(m.backLength);
    const waistX = mm((m.waist + 10) / 4);
    const flareX = Math.max(half, waistX) + (o.flare ?? 0);
    const mid = curve(underarm, P(underarm.x, underarm.y + (waistY - underarm.y) * 0.4), P(waistX, waistY - (waistY - underarm.y) * 0.35), P(waistX, waistY), 8);
    side = [...mid, P(flareX, hemY)];
  } else {
    side = line(underarm, P(half + (o.flare ?? 0), hemY));
  }
  const hemEnd = side[side.length - 1];
  const edges: OutlineEdge[] = [
    edge(neck, 'seam'),
    edge(shoulder, 'seam'),
    edge(armhole, 'seam'),
    edge(side, 'seam'),
    edge(line(hemEnd, P(0, hemY)), 'hem'),
    edge(line(P(0, hemY), P(0, neckDepth)), o.openFront ? 'seam' : 'fold'),
  ];
  return { edges, underarm, tip, neckW, armholeDepth, half };
}

export function sleeve(sz: SizeDef, length: number, hemNarrow: number, ease: number): PieceDef {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const aDepth = mm(m.chest / 6 + (kid ? 1.5 : 3));
  const half = mm((m.chest + ease) * 0.16 + (kid ? 0.5 : 1.5));
  const cap = aDepth * 0.58;
  const hemHalf = Math.max(half - mm(hemNarrow), mm(3));
  const left = P(-half, cap);
  const right = P(half, cap);
  const capL = curve(left, P(-half * 0.8, cap * 0.35), P(-half * 0.35, 0), P(0, 0), 10);
  const capR = curve(P(0, 0), P(half * 0.35, 0), P(half * 0.8, cap * 0.35), right, 10);
  const botR = P(hemHalf, cap + length);
  const botL = P(-hemHalf, cap + length);
  return {
    id: 'sleeve',
    nameEn: 'Sleeve',
    nameKa: 'სახელო',
    edges: [edge(capL, 'seam'), edge(capR, 'seam'), edge(line(right, botR), 'seam'), edge(line(botR, botL), 'hem'), edge(line(botL, left), 'seam')],
    grain: { a: P(0, cap + length * 0.15), b: P(0, cap + length * 0.85) },
    notches: [P(0, 0), P(-half, cap), P(half, cap)],
    cut: { count: 2, onFold: false },
  };
}

export function rect(id: string, nameEn: string, nameKa: string, w: number, h: number, cut: PieceDef['cut'], kinds: [OutlineEdge['kind'], OutlineEdge['kind'], OutlineEdge['kind'], OutlineEdge['kind']] = ['seam', 'seam', 'seam', 'seam']): PieceDef {
  // Long strips (rib bands, binding, elastic) are drawn standing up, so they never exceed the plotter roll width.
  if (w > 600 && w > h) [w, h] = [h, w];
  const a = P(0, 0);
  const b = P(w, 0);
  const c = P(w, h);
  const d = P(0, h);
  return {
    id,
    nameEn,
    nameKa,
    edges: [edge(line(a, b), kinds[0]), edge(line(b, c), kinds[1]), edge(line(c, d), kinds[2]), edge(line(d, a), kinds[3])],
    grain: { a: P(w / 2, h * 0.2), b: P(w / 2, h * 0.8) },
    notches: [],
    cut,
  };
}

export function torsoPieces(sz: SizeDef, o: TorsoOpts, withNames: { front: [string, string]; back: [string, string] }): PieceDef[] {
  const f = torso(sz, o, false);
  const b = torso(sz, o, true);
  const grainTop = o.frontNeckDepth + mm(8);
  const grain = { a: P(mm(3), grainTop), b: P(mm(3), o.length - mm(8)) };
  const notches = (t: ReturnType<typeof torso>) => [t.underarm, P(t.tip.x + (t.underarm.x - t.tip.x) * 0.22, t.tip.y + t.armholeDepth * 0.45)];
  const cut: PieceDef['cut'] = o.openFront ? { count: 2, onFold: false, mirror: true } : { count: 1, onFold: true };
  return [
    { id: 'front', nameEn: withNames.front[0], nameKa: withNames.front[1], edges: f.edges, grain, notches: notches(f), cut },
    { id: 'back', nameEn: withNames.back[0], nameKa: withNames.back[1], edges: b.edges, grain, notches: notches(b), cut: { count: 1, onFold: true } },
  ];
}

function tshirt(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const neckW = mm(m.neck / 6) + mm(0.5);
  const o: TorsoOpts = {
    ease: kid ? 8 : 10,
    length: mm(m.backLength + m.height * 0.16),
    sleeveless: false,
    flare: mm(0.4),
    frontNeckDepth: neckW + mm(1.5),
    backNeckDepth: mm(kid ? 1.5 : 2),
  };
  return [
    ...torsoPieces(sz, o, { front: ['Front', 'წინა ნაწილი'], back: ['Back', 'უკანა ნაწილი'] }),
    sleeve(sz, mm(m.armLength * 0.35), 1.5, o.ease),
    rect('neck-binding', 'Neck binding (rib)', 'ყელის ზოლი (რიბანა)', mm(m.neck * 0.88), mm(3.5), { count: 1, onFold: false, fabric: 'rib' }),
  ];
}

function dress(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const neckW = mm(m.neck / 6) + mm(1);
  const o: TorsoOpts = {
    ease: kid ? 8 : 8,
    length: mm(m.backLength + m.skirtLength * (kid ? 1.3 : 1.45)),
    sleeveless: true,
    waist: true,
    flare: mm(kid ? 6 : 8),
    frontNeckDepth: neckW + mm(2.5),
    backNeckDepth: mm(kid ? 2.5 : 3.5),
    neckExtra: mm(1),
  };
  return [
    ...torsoPieces(sz, o, { front: ['Dress front', 'კაბის წინა ნაწილი'], back: ['Dress back', 'კაბის უკანა ნაწილი'] }),
    rect('bias-binding', 'Neck & armhole bias binding', 'ყელისა და მკლავის ამოჭრის ირიბი ლენტი', mm(m.neck * 0.9 + m.chest / 6 * 4), mm(3.5), { count: 1, onFold: false }),
  ];
}

function skirt(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const top = mm((m.hip + 6) / 4);
  const length = mm(m.skirtLength);
  const bottom = top + mm(kid ? 5 : 8);
  const mk = (id: string, en: string, ka: string): PieceDef => ({
    id,
    nameEn: en,
    nameKa: ka,
    edges: [
      edge(line(P(0, 0), P(top, 0)), 'hem'), // waist casing for the elastic
      edge(line(P(top, 0), P(bottom, length)), 'seam'),
      edge(line(P(bottom, length), P(0, length)), 'hem'),
      edge(line(P(0, length), P(0, 0)), 'fold'),
    ],
    grain: { a: P(mm(3), mm(4)), b: P(mm(3), length - mm(4)) },
    notches: [P(top * 0.97, length * 0.02)],
    cut: { count: 1, onFold: true },
  });
  return [mk('skirt-front', 'Skirt front', 'ქვედაბოლოს წინა ნაწილი'), mk('skirt-back', 'Skirt back', 'ქვედაბოლოს უკანა ნაწილი'), rect('elastic', 'Waist elastic (cut length)', 'ელასტიკი წელზე', mm(m.waist * 0.9), mm(2.5), { count: 1, onFold: false }, ['none', 'none', 'none', 'none'])];
}

function hoodie(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const neckW = mm(m.neck / 6) + mm(1);
  const bandH = mm(kid ? 5 : 6);
  const o: TorsoOpts = {
    ease: kid ? 12 : 16,
    length: mm(m.backLength + m.height * 0.1) - bandH,
    sleeveless: false,
    flare: 0,
    frontNeckDepth: neckW + mm(1),
    backNeckDepth: mm(2),
    neckExtra: mm(1),
    openFront: true,
  };
  const hoodH = mm(m.height * 0.22);
  const hoodW = mm(m.height * 0.17);
  const neckLen = mm(m.neck * 0.42);
  const hood: PieceDef = {
    id: 'hood',
    nameEn: 'Hood side',
    nameKa: 'კაპიუშონის გვერდი',
    edges: [
      edge(curve(P(0, hoodH), P(0, hoodH * 0.45), P(hoodW * 0.05, hoodH * 0.1), P(hoodW * 0.3, 0), 10), 'hem'),
      edge(curve(P(hoodW * 0.3, 0), P(hoodW * 0.95, -hoodH * 0.02), P(hoodW * 1.05, hoodH * 0.5), P(hoodW * 0.95, hoodH), 12), 'seam'),
      edge(line(P(hoodW * 0.95, hoodH), P(0, hoodH)), 'seam'),
    ],
    grain: { a: P(hoodW * 0.45, hoodH * 0.25), b: P(hoodW * 0.45, hoodH * 0.75) },
    notches: [P(neckLen, hoodH), P(hoodW * 0.3, 0)],
    cut: { count: 2, onFold: false, mirror: true },
  };
  const pocketW = mm(m.chest * 0.42);
  const pocketH = mm(m.backLength * 0.45);
  return [
    ...torsoPieces(sz, o, { front: ['Front (zip side)', 'წინა ნაწილი (ელვის მხარე)'], back: ['Back', 'უკანა ნაწილი'] }),
    sleeve(sz, mm(m.armLength) - mm(kid ? 4 : 5), 5, o.ease),
    hood,
    rect('pocket', 'Kangaroo pocket', 'კენგურუს ჯიბე', pocketW, pocketH, { count: 1, onFold: false }, ['hem', 'seam', 'hem', 'seam']),
    rect('cuff', 'Cuff (rib)', 'სახელოს მანჟეტი (რიბანა)', mm(m.chest * 0.17 + 2) * 0.85, mm(kid ? 4 : 5) * 2, { count: 2, onFold: false, fabric: 'rib' }),
    rect('hem-band', 'Hem band (rib)', 'ბოლოს ზოლი (რიბანა)', mm(m.chest + o.ease) * 0.88, bandH * 2, { count: 1, onFold: false, fabric: 'rib' }),
  ];
}

function tote(sz: SizeDef): PieceDef[] {
  // One-size accessory: the "grading" scales the bag with the size label so a range gives S / M / L bags.
  const f = Math.min(1.4, Math.max(0.5, sz.m.chest / 94));
  return [
    rect('bag-panel', 'Bag panel', 'ჩანთის პანელი', 360 * f, 400 * f, { count: 2, onFold: false }, ['hem', 'seam', 'seam', 'seam']),
    rect('strap', 'Strap', 'სახელური', 60 * f, 700 * f, { count: 2, onFold: false }),
    rect('inner-pocket', 'Inner pocket', 'შიდა ჯიბე', 160 * f, 180 * f, { count: 1, onFold: false }, ['hem', 'seam', 'seam', 'seam']),
  ];
}

export const CORE_BUILDERS: Partial<Record<GarmentType, (sz: SizeDef) => PieceDef[]>> = { tshirt, dress, skirt, hoodie, tote };
