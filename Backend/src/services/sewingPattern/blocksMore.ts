/**
 * Sewing pattern studio — extended garment library: vest, trousers, shorts, apron, jacket, shirt, bucket hat, scarf.
 * Exports: MORE_BUILDERS.
 *
 * Same conventions as blocks.ts: millimetres, y down, one builder per garment returns the pieces of ONE size, edges are
 * tagged seam/hem/fold and the allowances are added later. Simplified commercial blocks — the owner checks the test
 * square and a toile before selling.
 */
import { edge, mm, rect, sleeve, torsoPieces } from './blocks';
import type { TorsoOpts } from './blocks';
import { curve, line, P } from './geometry';
import type { GarmentType, PieceDef, Point, SizeDef } from './types';

const ribCut: PieceDef['cut'] = { count: 1, onFold: false, fabric: 'rib' };

function vest(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const neckW = mm(m.neck / 6) + mm(1);
  const o: TorsoOpts = {
    ease: kid ? 8 : 10,
    length: mm(m.backLength + m.height * 0.09),
    sleeveless: true,
    flare: 0,
    frontNeckDepth: neckW + mm(kid ? 7 : 10), // a V neck
    backNeckDepth: mm(2),
    neckExtra: mm(1),
    openFront: true,
  };
  return [
    ...torsoPieces(sz, o, { front: ['Vest front', 'ჟილეტის წინა ნაწილი'], back: ['Vest back', 'ჟილეტის უკანა ნაწილი'] }),
    rect('vest-facing', 'Front facing (interfaced)', 'წინა ნაწილის შიდა ზოლი (ფლიზელინით)', mm(6), o.length - o.frontNeckDepth, { count: 2, onFold: false, fabric: 'interfacing', mirror: true }),
    rect('welt-pocket', 'Pocket welt', 'ჯიბის ლენტი', mm(kid ? 9 : 13), mm(4), { count: 2, onFold: false }),
    rect('armhole-binding', 'Armhole bias binding', 'მკლავის ამოჭრის ირიბი ლენტი', mm(m.chest / 6 * 3.6), mm(3.5), { count: 2, onFold: false }),
  ];
}

interface LegOpts {
  lengthMm: number; // waist seam to hem
  hemRatio: number; // hem width ÷ width at the crotch level
  ease: number; // cm on the hip
}

// One trouser leg: centre front/back line at x = 0, crotch extension to the left, side seam to the right.
export function leg(sz: SizeDef, o: LegOpts, back: boolean): PieceDef {
  const m = sz.m;
  const rise = mm(m.crotchDepth) + (back ? mm(1) : 0);
  const hipY = rise * 0.55;
  const hipW = mm((m.hip + o.ease) / 4) + (back ? mm(1) : -mm(1));
  const waistW = mm((m.waist + 6) / 4) + (back ? mm(2) : mm(1)) + (hipW - mm((m.hip + o.ease) / 4)) / 2;
  const ext = mm(m.hip / (back ? 10 : 20));
  const width = hipW + ext;
  const hemW = width * o.hemRatio;
  const cx = (hipW - ext) / 2;
  const hemOut = cx + hemW / 2;
  const hemIn = cx - hemW / 2;
  const top = back ? -mm(1.5) : 0;
  const A = P(0, top);
  const B = P(Math.min(waistW, hipW + mm(2)), 0);
  const C = P(hipW, hipY);
  const D = P(hemOut, o.lengthMm);
  const E = P(hemIn, o.lengthMm);
  const F = P(-ext, rise);
  const side = [...curve(B, P(B.x + (C.x - B.x) * 0.2, B.y + hipY * 0.4), P(C.x, C.y - hipY * 0.35), C, 8), D];
  const crotch = [...curve(F, P(-ext * 0.75, rise), P(0, rise * 0.97), P(0, rise * 0.72), 10), A];
  const nm = back ? ['Back leg', 'უკანა ტოტი'] : ['Front leg', 'წინა ტოტი'];
  return {
    id: back ? 'leg-back' : 'leg-front',
    nameEn: nm[0],
    nameKa: nm[1],
    edges: [edge(line(A, B), 'seam'), edge(side, 'seam'), edge(line(D, E), 'hem'), edge(line(E, F), 'seam'), edge(crotch, 'seam')],
    grain: { a: P(cx, rise + mm(6)), b: P(cx, o.lengthMm - mm(8)) },
    notches: [P(0, rise * 0.72), P(C.x, C.y)],
    cut: { count: 2, onFold: false, mirror: true },
  };
}

function trousersLike(sz: SizeDef, o: LegOpts, names: { band: [string, string] }): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  return [
    leg(sz, o, false),
    leg(sz, o, true),
    rect('waistband', names.band[0], names.band[1], mm(m.waist + 6), mm(kid ? 7 : 9), { count: 1, onFold: true }),
    rect('pocket-bag', 'Pocket bag', 'ჯიბის ტომარა', mm(kid ? 12 : 17), mm(kid ? 16 : 24), { count: 4, onFold: false }),
    rect('elastic', 'Waist elastic (cut length)', 'ელასტიკი წელზე', mm(m.waist * 0.92), mm(3), { count: 1, onFold: false }, ['none', 'none', 'none', 'none']),
  ];
}

function trousers(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const band = mm(kid ? 3.5 : 4.5);
  return trousersLike(sz, { lengthMm: mm(m.height * (kid ? 0.58 : 0.6)) - band, hemRatio: 0.62, ease: kid ? 8 : 10 }, { band: ['Waistband', 'წელის ქამარი'] });
}

function shorts(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const band = mm(kid ? 3.5 : 4.5);
  return trousersLike(sz, { lengthMm: mm(m.height * (kid ? 0.28 : 0.27)) - band, hemRatio: 1.0, ease: kid ? 8 : 10 }, { band: ['Waistband', 'წელის ქამარი'] });
}

function apron(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const bibTop = mm(m.chest * 0.1 + 2);
  const bibH = mm(m.backLength * 0.95);
  const waistHalf = mm((m.waist + 12) / 4);
  const skirtHalf = waistHalf + mm(kid ? 6 : 10);
  const total = mm(m.backLength + m.height * (kid ? 0.14 : 0.2));
  const half = [
    edge(line(P(0, 0), P(bibTop, 0)), 'hem'),
    edge(curve(P(bibTop, 0), P(bibTop * 1.05, bibH * 0.4), P(waistHalf * 0.75, bibH * 0.6), P(waistHalf, bibH), 10), 'hem'),
    edge(line(P(waistHalf, bibH), P(skirtHalf, total)), 'hem'),
    edge(line(P(skirtHalf, total), P(0, total)), 'hem'),
    edge(line(P(0, total), P(0, 0)), 'fold'),
  ];
  return [
    { id: 'apron-body', nameEn: 'Apron body', nameKa: 'წინსაფარი (ძირითადი ნაწილი)', edges: half, grain: { a: P(mm(3), mm(8)), b: P(mm(3), total - mm(8)) }, notches: [P(waistHalf, bibH)], cut: { count: 1, onFold: true } },
    rect('neck-strap', 'Neck strap', 'კისრის ზოლი', mm(kid ? 4 : 5), mm(m.neck * 1.6 + 25), { count: 1, onFold: false }),
    rect('waist-tie', 'Waist tie', 'წელის ზოლი', mm(5), mm(m.waist * 0.85 + 30), { count: 2, onFold: false }),
    rect('apron-pocket', 'Patch pocket', 'ზედა ჯიბე', mm(kid ? 12 : 18), mm(kid ? 12 : 17), { count: 1, onFold: false }, ['hem', 'seam', 'seam', 'seam']),
  ];
}

// A jacket-style top: open front, hip length, long sleeve, collar, pockets, rib cuffs and hem band.
function jacket(sz: SizeDef): PieceDef[] {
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
  return [
    ...torsoPieces(sz, o, { front: ['Jacket front', 'ქურთუკის წინა ნაწილი'], back: ['Jacket back', 'ქურთუკის უკანა ნაწილი'] }),
    sleeve(sz, mm(m.armLength) - mm(kid ? 4 : 5), 3, o.ease),
    rect('collar', 'Collar', 'საყელო', mm(m.neck * 0.52), mm(kid ? 9 : 11), { count: 2, onFold: false }),
    rect('welt-pocket', 'Welt pocket', 'ჯიბე (ლენტით)', mm(kid ? 11 : 15), mm(kid ? 13 : 18), { count: 2, onFold: false }, ['hem', 'seam', 'seam', 'seam']),
    rect('cuff', 'Cuff (rib)', 'სახელოს მანჟეტი (რიბანა)', mm(m.chest * 0.17 + 2) * 0.85, mm(kid ? 4 : 5) * 2, { count: 2, onFold: false, fabric: 'rib' }),
    rect('hem-band', 'Hem band (rib)', 'ბოლოს ზოლი (რიბანა)', mm(m.chest + o.ease) * 0.88, bandH * 2, ribCut),
  ];
}

// A button-up shirt: open front with a placket, yoke omitted for simplicity, collar stand + collar, cuffs.
function shirt(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const neckW = mm(m.neck / 6) + mm(1);
  const o: TorsoOpts = {
    ease: kid ? 10 : 14,
    length: mm(m.backLength + m.height * 0.17),
    sleeveless: false,
    flare: mm(0.5),
    frontNeckDepth: neckW + mm(1.5),
    backNeckDepth: mm(2),
    neckExtra: mm(1),
    openFront: true,
  };
  return [
    ...torsoPieces(sz, o, { front: ['Shirt front', 'პერანგის წინა ნაწილი'], back: ['Shirt back', 'პერანგის უკანა ნაწილი'] }),
    sleeve(sz, mm(m.armLength) - mm(kid ? 5 : 6), 3, o.ease),
    rect('collar-stand', 'Collar stand', 'საყელოს სადგარი', mm(m.neck * 0.5 + 2), mm(3.5), { count: 2, onFold: false, fabric: 'interfacing' }),
    rect('collar', 'Collar', 'საყელო', mm(m.neck * 0.5 + 2), mm(kid ? 5 : 6), { count: 2, onFold: false }),
    rect('placket', 'Button placket', 'ღილების ზოლი', mm(4), o.length, { count: 2, onFold: false, mirror: true }),
    rect('shirt-cuff', 'Cuff', 'მანჟეტი', mm(m.chest * 0.17 + 5), mm(kid ? 5 : 6), { count: 2, onFold: false }),
    rect('breast-pocket', 'Breast pocket', 'მკერდის ჯიბე', mm(kid ? 9 : 12), mm(kid ? 10 : 13), { count: 1, onFold: false }, ['hem', 'seam', 'seam', 'seam']),
  ];
}

/** Head circumference in cm (babies ~46 cm up to ~58 cm for a large adult). */
export function headCircumference(sz: SizeDef): number {
  const h = sz.group === 'kids' ? 40 + sz.m.height * 0.11 : sz.sex === 'men' ? 56 + (sz.m.height - 174) * 0.1 : 54 + (sz.m.height - 164) * 0.1;
  return Math.round(h * 10) / 10;
}

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 24): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return P(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });

// Bucket hat: round crown, side band, brim cut in two half rings (cut twice: outer + lining).
function hat(sz: SizeDef): PieceDef[] {
  const head = headCircumference(sz);
  const r = mm(head / (2 * Math.PI)) + mm(0.4);
  const sideH = mm(sz.group === 'kids' ? 6 : 7.5);
  const brimW = mm(sz.group === 'kids' ? 4.5 : 6);
  const crown: Point[] = arc(0, 0, r, 0, Math.PI * 2, 36).slice(0, -1);
  const ro = r + brimW;
  const outer = arc(0, 0, ro, Math.PI, 2 * Math.PI, 24);
  const inner = arc(0, 0, r, 2 * Math.PI, Math.PI, 24);
  return [
    { id: 'crown', nameEn: 'Crown (top circle)', nameKa: 'თავი (წრე)', edges: [edge(crown, 'seam')], grain: { a: P(0, -r * 0.5), b: P(0, r * 0.5) }, notches: [P(0, -r), P(r, 0), P(0, r), P(-r, 0)], cut: { count: 2, onFold: false } },
    rect('hat-side', 'Side band', 'გვერდითი ზოლი', mm(head) + mm(2), sideH, { count: 2, onFold: false }),
    { id: 'brim', nameEn: 'Brim (half ring)', nameKa: 'ფარფლი (ნახევარი რგოლი)', edges: [edge(outer, 'seam'), edge(line(P(ro, 0), P(r, 0)), 'seam'), edge(inner, 'seam'), edge(line(P(-r, 0), P(-ro, 0)), 'seam')], grain: { a: P(0, -ro * 0.9), b: P(0, -r * 1.1) }, notches: [P(0, -r), P(0, -ro)], cut: { count: 4, onFold: false } },
  ];
}

// Scarf: one long panel (cut twice, joined into a loop or sewn flat); the size scales the length.
function scarf(sz: SizeDef): PieceDef[] {
  const f = Math.min(1.5, Math.max(0.45, sz.m.chest / 94));
  return [
    rect('scarf-panel', 'Scarf panel', 'შარფის ზოლი', 200 * Math.min(1.2, f), 1500 * f, { count: 2, onFold: false }),
    rect('scarf-tab', 'Label / tassel tab', 'ეტიკეტის ან ფოჩის ზოლი', 120, 60, { count: 2, onFold: false }),
  ];
}

export const MORE_BUILDERS: Partial<Record<GarmentType, (sz: SizeDef) => PieceDef[]>> = { vest, trousers, shorts, apron, jacket, shirt, hat, scarf };
