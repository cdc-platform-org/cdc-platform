/**
 * Sewing pattern studio — vector technical illustrations for the numbered construction steps (like the diagrams of a
 * commercial pattern booklet). One diagram per step key, drawn as Prim[] inside a 60 × 42 mm frame.
 * Exports: stepDiagram, DIAGRAM_W, DIAGRAM_H, legendPrims, stepKeyFor, DiagramLang.
 *
 * Visual language (explained by the legend line above the steps): right side of the fabric is shaded, the wrong side is
 * light grey, red dashes are stitching, black arrows show direction, the red thick dashes mark the seam of THIS step.
 * Garment steps highlight the real seam on the pattern's own front flat sketch (shoulder, side, armhole, hem, ...);
 * detail steps (pockets, zip, collar, hem, elastic, brim, ...) are schematic close-ups. Sweatshirt / joggers / tracksuit
 * steps are drawn on their real flats with rib bands, waistband and drawstring (stepDiagramsKnit.ts).
 * Labels are in ONE language (the EN and KA instruction PDFs are separate documents).
 */
import { transformPrims, type Prim, type Style } from './drawing';
import { FABRIC, RIB } from './diagram';
import { flatSketchMarks, primsBox } from './flatSketch';
import { P } from './geometry';
import { STEP } from './guideText';
import { knitDiagram } from './stepDiagramsKnit';
import type { PatternSpec, Point } from './types';

export const DIAGRAM_W = 60;
export const DIAGRAM_H = 42;
export type DiagramLang = 'en' | 'ka';

const INK = '#111827';
const MUTED = '#6b7280';
const RS = '#c7d2fe'; // right side of the fabric
const RS_LINE = '#6366f1';
const WS = '#f3f4f6'; // wrong side
const WS_LINE = '#9ca3af';
const STITCH = '#dc2626';

const RSF: Style = { stroke: RS_LINE, width: 0.35, fill: RS };
const WSF: Style = { stroke: WS_LINE, width: 0.35, fill: WS };
const ST: Style = { stroke: STITCH, width: 0.5, dash: [1.5, 1] };
const HI: Style = { stroke: STITCH, width: 1, dash: [2.4, 1.2] };

const poly = (pts: Point[], style: Style, closed = false): Prim => ({ t: 'poly', pts, closed, style });
const rect = (x: number, y: number, w: number, h: number, style: Style): Prim => ({ t: 'rect', x, y, w, h, style });
const label = (x: number, y: number, text: string, size = 2.5, anchor: 'start' | 'middle' | 'end' = 'middle', color = MUTED): Prim => ({ t: 'text', x, y, size, text, anchor, color });
const circle = (cx: number, cy: number, r: number, style: Style, n = 28): Prim => poly(Array.from({ length: n }, (_, i) => P(cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI))), style, true);
const tr = (l: DiagramLang, en: string, ka: string) => (l === 'ka' ? ka : en);

function arrow(a: Point, b: Point, color = INK, w = 0.45): Prim[] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const h = 2.2;
  const wing = (s: number) => P(b.x - h * Math.cos(ang + s * 0.45), b.y - h * Math.sin(ang + s * 0.45));
  return [poly([a, b], { stroke: color, width: w }), poly([wing(1), b, wing(-1)], { stroke: color, width: w })];
}

export function legendPrims(x: number, y: number, l: DiagramLang = 'en'): Prim[] {
  return [
    rect(x, y - 2.6, 5, 3, RSF),
    label(x + 6.5, y, tr(l, 'RS right side', 'სწორი მხარე'), 2.8, 'start'),
    rect(x + 52, y - 2.6, 5, 3, WSF),
    label(x + 58.5, y, tr(l, 'WS wrong side', 'უკუღმა მხარე'), 2.8, 'start'),
    poly([P(x + 108, y - 1), P(x + 116, y - 1)], ST),
    label(x + 118, y, tr(l, 'stitch', 'ნაკერი'), 2.8, 'start'),
    poly([P(x + 143, y - 1), P(x + 151, y - 1)], HI),
    label(x + 153, y, tr(l, 'this step', 'ეს ნაბიჯი'), 2.8, 'start'),
  ];
}

// ---- garment steps: highlight the seam on the pattern's own flat sketch --------------------------------------------------
const MARKS: Record<string, string[]> = {
  shoulders: ['shoulder'],
  neckband: ['neck'],
  binding: ['neck', 'armhole'],
  sleeves: ['armhole'],
  sides: ['side'],
  sidesNoSleeve: ['side'],
  cuffs: ['sleeveHem'],
  shirtCuffs: ['sleeveHem'],
  hemBand: ['hem'],
  hem: ['hem'],
  zip: ['centre'],
  facing: ['centre', 'neck'],
  buttons: ['centre'],
  collarJacket: ['neck'],
  collarShirt: ['neck'],
  crotch: ['crotch', 'inseam'],
  trouserSides: ['side'],
  waistbandElastic: ['waist'],
  waistCasing: ['waist'],
  waistDrawstring: ['waist'],
  sidePanels: ['side'],
  ankleCuffs: ['hem'],
  skirtSides: ['side'],
  apronHems: ['outline'],
  kangaroo: ['pocketSides'],
  press: [],
};

// Steps that show the finished garment (or the part already on it) use the full flat; construction steps use the bare
// body so the diagram does not show cuffs, bands or pockets before they are sewn.
const FULL_FLAT = new Set(['press', 'kangaroo']);
const FABRIC_FILLS = new Set([FABRIC.fill, RIB.fill]);

function garmentDiagram(spec: PatternSpec, key: string): Prim[] {
  const { prims, marks } = flatSketchMarks(spec, 'front', { detail: FULL_FLAT.has(key) ? 'full' : 'body' });
  const box = primsBox(prims);
  const k = Math.min((DIAGRAM_W - 6) / Math.max(box.w, 1), (DIAGRAM_H - 6) / Math.max(box.h, 1));
  const dx = DIAGRAM_W / 2 - ((box.minX + box.maxX) / 2) * k;
  const dy = DIAGRAM_H / 2 - ((box.minY + box.maxY) / 2) * k;
  // Re-colour the flat: shaded right side with a light outline.
  const tinted = prims.map((p): Prim => (p.t === 'poly' && FABRIC_FILLS.has(p.style.fill) ? { ...p, style: { ...p.style, fill: RS, stroke: RS_LINE, width: 0.4 } } : p));
  const out = transformPrims(tinted, k, dx, dy);
  const tp = (q: Point) => P(q.x * k + dx, q.y * k + dy);
  for (const name of MARKS[key] ?? []) for (const line of marks[name] ?? []) out.push(poly(line.map(tp), HI, name === 'outline'));
  if (key === 'press') {
    out.push(poly([P(46, 8), P(50, 13), P(57, 4)], { stroke: '#16a34a', width: 1.2 }));
  }
  return out;
}

// ---- schematic close-ups ---------------------------------------------------------------------------------------------------
const layout = (l: DiagramLang): Prim[] => [
  rect(4, 4, 52, 34, RSF),
  poly([P(4, 4), P(4, 38)], { stroke: STITCH, width: 0.8, dash: [3, 1.5] }),
  label(7, 41.5, tr(l, 'fold', 'ნაკეცი'), 2.4, 'start', STITCH),
  label(56, 41.5, tr(l, 'selvedge', 'ქსოვილის ნაპირი'), 2.4, 'end'),
  poly([P(8, 10), P(26, 8), P(30, 22), P(8, 26)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  poly([P(8, 28), P(24, 28), P(24, 36), P(8, 36)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  poly([P(34, 8), P(50, 8), P(46, 24), P(34, 24)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  poly([P(32, 28), P(52, 28), P(52, 36), P(32, 36)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  ...arrow(P(15, 12), P(15, 22), INK, 0.4),
  ...arrow(P(40, 10), P(40, 21), INK, 0.4),
  ...arrow(P(42, 29.5), P(42, 34.5), INK, 0.4),
  label(30, 3, tr(l, 'grainline parallel to selvedge', 'ძაფის მიმართულება ნაპირის პარალელურად'), 2.4),
];

const fuse = (l: DiagramLang): Prim[] => [
  rect(6, 10, 30, 24, WSF),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => poly([P(6, 10 + i * 3 + 2), P(6 + Math.min(30, 24 - i * 3 + 6), 10 + i * 3 + 2 - Math.min(30, 24 - i * 3 + 6) * 0.0)], { stroke: WS_LINE, width: 0.2 })),
  label(21, 39, tr(l, 'interfacing on WS', 'ფლიზელინი უკუღმა მხარეს'), 2.3),
  poly([P(36, 16), P(54, 16), P(56, 24), P(36, 26)], { stroke: INK, width: 0.45, fill: '#e5e7eb' }, true),
  poly([P(38, 16), P(40, 11), P(50, 11), P(52, 16)], { stroke: INK, width: 0.45 }),
  ...arrow(P(46, 7), P(46, 13), STITCH, 0.5),
  label(46, 5, tr(l, 'press', 'დააუთოეთ'), 2.5, 'middle', STITCH),
];

// Two layers stitched right sides together (cross-section / perspective strip).
function joinDetail(l: DiagramLang, a: string, b: string): Prim[] {
  return [
    poly([P(6, 24), P(46, 24), P(54, 14), P(14, 14)], RSF, true),
    poly([P(6, 28), P(46, 28), P(46, 24), P(6, 24)], { stroke: RS_LINE, width: 0.3, fill: '#a5b4fc' }, true),
    poly([P(6, 12), P(46, 12), P(54, 2), P(14, 2)], WSF, true),
    poly([P(12, 21), P(52, 21)], ST),
    ...arrow(P(14, 33), P(48, 33), STITCH, 0.6),
    label(30, 38.5, tr(l, 'RS together', 'პირისპირ (სწორი მხარეებით ერთმანეთისკენ)'), 2.4),
    label(5, 8, a, 2.4, 'start'),
    label(5, 20, b, 2.4, 'start'),
  ];
}

function patchPocket(l: DiagramLang): Prim[] {
  return [
    rect(6, 3, 48, 36, RSF),
    rect(19, 13, 22, 20, { stroke: INK, width: 0.4, fill: '#ffffff' }),
    poly([P(20.5, 19), P(20.5, 31.5), P(39.5, 31.5), P(39.5, 19)], ST),
    poly([P(19, 15.5), P(41, 15.5)], ST),
    poly([P(19, 17), P(41, 17)], ST),
    ...arrow(P(12, 14), P(12, 30), INK, 0.4),
    label(30, 11.5, tr(l, 'hem the top first', 'ჯერ ზედა ნაპირი'), 2.2),
  ];
}

const weltPocket = (l: DiagramLang): Prim[] => [
  rect(6, 3, 48, 36, RSF),
  rect(18, 17, 24, 3.2, { stroke: INK, width: 0.45, fill: '#4338ca' }),
  rect(16, 14, 28, 9, { stroke: STITCH, width: 0.5, dash: [1.5, 1] }),
  rect(17, 21, 26, 5, WSF),
  label(30, 33, tr(l, 'cut the slot, turn the welt', 'გაჭერით ჭრილი, ტომარა შიგნით'), 2.4),
  ...arrow(P(10, 30), P(10, 22), INK, 0.4),
];

const zip = (): Prim[] => [
  rect(4, 3, 24, 36, RSF),
  rect(32, 3, 24, 36, RSF),
  rect(28, 3, 4, 36, { stroke: INK, width: 0.35, fill: '#e5e7eb' }),
  ...Array.from({ length: 11 }, (_, i) => poly([P(27.2, 5 + i * 3.1), P(32.8, 5 + i * 3.1)], { stroke: INK, width: 0.3 })),
  poly([P(25.5, 3), P(25.5, 39)], ST),
  poly([P(34.5, 3), P(34.5, 39)], ST),
  rect(28, 6, 4, 5, { stroke: INK, width: 0.4, fill: '#fbbf24' }),
  ...arrow(P(30, 14), P(30, 30), STITCH, 0.5),
];

const buttons = (l: DiagramLang): Prim[] => [
  rect(8, 3, 22, 36, RSF),
  rect(30, 3, 22, 36, WSF),
  ...[8, 17, 26, 35].flatMap((y) => [poly([P(12, y), P(24, y)], { stroke: INK, width: 0.7 }), circle(40, y, 2.2, { stroke: INK, width: 0.4, fill: '#ffffff' }, 14), poly([P(39, y), P(41, y)], { stroke: INK, width: 0.25 })]),
  label(18, 41, tr(l, 'buttonholes', 'საღილეები'), 2.3),
  label(41, 41, tr(l, 'buttons', 'ღილები'), 2.3),
];

const hoodDiagram = (l: DiagramLang): Prim[] => [
  poly([P(10, 38), P(10, 12), P(20, 4), P(36, 3), P(48, 12), P(48, 38)], RSF, true),
  poly([P(36, 3), P(48, 12), P(48, 38)], HI),
  ...arrow(P(52, 10), P(52, 30), STITCH, 0.5),
  label(29, 41, tr(l, 'sew the curved back seam', 'შეაკერეთ მომრგვალებული უკანა ნაკერი'), 2.3),
  poly([P(10, 12), P(20, 4)], { stroke: INK, width: 0.5, dash: [1, 1] }),
  label(14, 9, tr(l, 'face', 'სახე'), 2.2, 'end'),
];

const collar = (l: DiagramLang, stand: boolean): Prim[] => [
  poly(Array.from({ length: 21 }, (_, i) => P(30 + 20 * Math.cos(Math.PI * (i / 20)), 14 + 14 * Math.sin(Math.PI * (i / 20)))), RSF),
  poly(Array.from({ length: 21 }, (_, i) => P(30 + 22 * Math.cos(Math.PI * (i / 20)), 12 + 17 * Math.sin(Math.PI * (i / 20)))), { stroke: RS_LINE, width: 0.4 }),
  poly([P(10, 14), P(8, 11), P(14, 6), P(30, 4), P(46, 6), P(52, 11), P(50, 14)], { stroke: INK, width: 0.45, fill: '#ffffff' }, true),
  poly([P(11, 14), P(31, 14), P(49, 14)], HI),
  ...(stand ? [rect(12, 15.5, 36, 3.5, { stroke: INK, width: 0.4, fill: '#e0e7ff' }), circle(30, 17.2, 1, { stroke: INK, width: 0.3, fill: '#ffffff' }, 10)] : []),
  ...arrow(P(10, 35), P(50, 35), STITCH, 0.5),
  label(30, 40.5, stand ? tr(l, 'collar + stand to the neckline', 'საყელო დგართან ერთად ყელის ამონაჭერზე') : tr(l, 'collar to the neckline', 'საყელო ყელის ამონაჭერზე'), 2.2),
];

const ring = (l: DiagramLang, kind: 'cuff' | 'band'): Prim[] => [
  poly([P(8, 4), P(52, 4), P(48, 22), P(12, 22)], RSF, true),
  rect(11, 22, 38, 9, { stroke: INK, width: 0.4, fill: '#e5e7eb' }),
  ...Array.from({ length: 12 }, (_, i) => poly([P(14 + i * 3, 22), P(14 + i * 3, 31)], { stroke: WS_LINE, width: 0.25 })),
  poly([P(12, 22), P(48, 22)], ST),
  ...arrow(P(8, 36), P(14, 36), INK, 0.45),
  ...arrow(P(52, 36), P(46, 36), INK, 0.45),
  label(30, 38.5, kind === 'cuff' ? tr(l, 'rib ring on the sleeve', 'რიბანის რგოლი სახელოზე') : tr(l, 'rib ring on the hem', 'რიბანის რგოლი ბოლოზე'), 2.3),
  label(30, 41.5, tr(l, 'stretch slightly', 'ოდნავ გაჭიმეთ'), 2.2),
];

// Hem turned twice, seen in section.
const hemSection = (l: DiagramLang): Prim[] => [
  rect(4, 12, 52, 3, RSF),
  rect(4, 15, 24, 3, WSF),
  rect(4, 18, 24, 3, RSF),
  poly([P(4, 24), P(28, 24)], { stroke: MUTED, width: 0.3, dash: [1, 1] }),
  poly([P(10, 17), P(52, 17)], ST),
  poly([P(10, 19), P(52, 19)], ST),
  ...arrow(P(30, 9), P(14, 9), INK, 0.45),
  label(46, 8, tr(l, '1st turn · 2nd turn', 'ორჯერ ჩაკეცვა'), 2.4, 'middle'),
  label(32, 30, tr(l, 'topstitch / twin needle', 'ზედა ნაკერი / ორმაგი ნემსი'), 2.4),
  label(32, 35, tr(l, 'then press', 'შემდეგ დააუთოეთ'), 2.4, 'middle', STITCH),
];

const casing = (l: DiagramLang, waistband: boolean): Prim[] => [
  rect(4, 8, 52, 3, RSF),
  rect(4, 11, 52, waistband ? 8 : 6, WSF),
  poly([P(4, waistband ? 19 : 17), P(52, waistband ? 19 : 17)], ST),
  poly([P(8, 14.5), P(14, 12.5), P(20, 14.5), P(26, 12.5), P(32, 14.5), P(38, 12.5), P(44, 14.5), P(50, 12.5)], { stroke: '#16a34a', width: 0.8 }),
  ...arrow(P(10, 27), P(46, 27), STITCH, 0.5),
  label(30, 33, waistband ? tr(l, 'band folded over the waist edge', 'ქამარი წელის ნაპირზე') : tr(l, 'casing for the elastic', 'ტუნელი რეზინისთვის'), 2.3),
  label(30, 38, tr(l, 'leave a 4 cm gap', 'დატოვეთ 4 სმ ღიობი'), 2.3, 'middle', STITCH),
];

const hatCrown = (l: DiagramLang): Prim[] => [
  circle(30, 21, 17, RSF, 36),
  circle(30, 21, 11, { stroke: STITCH, width: 0.5, dash: [1.5, 1], fill: '#e0e7ff' }, 36),
  ...[0, 90, 180, 270].map((a) => poly([P(30 + 11 * Math.cos((a * Math.PI) / 180), 21 + 11 * Math.sin((a * Math.PI) / 180)), P(30 + 17 * Math.cos((a * Math.PI) / 180), 21 + 17 * Math.sin((a * Math.PI) / 180))], { stroke: INK, width: 0.5 })),
  label(30, 22, tr(l, 'crown', 'ქუდის თავი'), 2.6),
  label(30, 41, tr(l, 'match the 4 marks', 'დაამთხვიეთ 4 ნიშნული'), 2.3),
];

const hatBrim = (l: DiagramLang): Prim[] => [
  poly([...Array.from({ length: 21 }, (_, i) => P(30 + 24 * Math.cos(Math.PI + Math.PI * (i / 20)), 32 + 28 * Math.sin(Math.PI + Math.PI * (i / 20)))), ...Array.from({ length: 21 }, (_, i) => P(30 + 12 * Math.cos(2 * Math.PI - Math.PI * (i / 20)), 32 + 14 * Math.sin(2 * Math.PI - Math.PI * (i / 20))))], RSF, true),
  ...[19, 21.5].map((r) => poly(Array.from({ length: 21 }, (_, i) => P(30 + r * Math.cos(Math.PI + Math.PI * (i / 20)), 32 + r * 1.17 * Math.sin(Math.PI + Math.PI * (i / 20)))), ST)),
  label(30, 38, tr(l, 'brim: rows of topstitching', 'ფარფლი: ზედა ნაკერის რიგები'), 2.4),
];

const scarf = (l: DiagramLang): Prim[] => [
  rect(4, 8, 52, 14, RSF),
  poly([P(4, 22), P(18, 22)], ST),
  poly([P(36, 22), P(56, 22)], ST),
  poly([P(18, 22), P(36, 22)], { stroke: '#16a34a', width: 1.2 }),
  poly([P(4, 8), P(56, 8), P(56, 22)], ST),
  label(27, 27, tr(l, '15 cm gap', '15 სმ ღიობი'), 2.4, 'middle', '#16a34a'),
  ...arrow(P(46, 34), P(24, 34), INK, 0.45),
  label(30, 40, tr(l, 'turn right side out', 'გადმოაბრუნეთ სწორ მხარეზე'), 2.4),
];

const tote = (l: DiagramLang): Prim[] => [
  rect(12, 12, 36, 28, RSF),
  poly([P(12, 12), P(20, 3), P(22, 12)], { stroke: INK, width: 0.7 }),
  poly([P(38, 12), P(40, 3), P(48, 12)], { stroke: INK, width: 0.7 }),
  poly([P(14, 12), P(14, 38), P(46, 38), P(46, 12)], ST),
  poly([P(12, 40), P(16, 36), P(16, 40)], { stroke: STITCH, width: 0.5 }, true),
  poly([P(48, 40), P(44, 36), P(44, 40)], { stroke: STITCH, width: 0.5 }, true),
  label(30, 24, tr(l, 'sides + bottom', 'გვერდები და ძირი'), 2.5),
];

const apronStrap = (l: DiagramLang): Prim[] => [
  rect(4, 14, 52, 6, RSF),
  poly([P(4, 14), P(4, 20)], ST),
  poly([P(4, 20), P(56, 20)], ST),
  poly([P(56, 14), P(56, 20)], { stroke: MUTED, width: 0.3, dash: [1, 1] }),
  ...arrow(P(30, 30), P(30, 24), INK, 0.45),
  label(30, 36, tr(l, 'sew long edge + one end, turn', 'გრძელი ნაპირი და ერთი ბოლო, გადმოაბრუნეთ'), 2.3),
];

export function stepDiagram(key: string, spec: PatternSpec, lang: DiagramLang = 'en'): Prim[] {
  // Knitwear (sweatshirt, joggers, tracksuit) steps are drawn on the real top / joggers flats.
  const knit = knitDiagram(key, spec, lang);
  if (knit) return knit;
  switch (key) {
    case 'prep': return layout(lang);
    case 'interfacing': return fuse(lang);
    case 'patchPocket': return patchPocket(lang);
    case 'weltPocket': return weltPocket(lang);
    case 'kangaroo': return garmentDiagram(spec, 'kangaroo'); // the pattern's own pocket, its stitched sides highlighted
    case 'zip': return zip();
    case 'buttons': return buttons(lang);
    case 'hood': return hoodDiagram(lang);
    case 'collarJacket': return collar(lang, false);
    case 'collarShirt': return collar(lang, true);
    case 'cuffs': return ring(lang, 'cuff');
    case 'shirtCuffs': return ring(lang, 'cuff');
    case 'hemBand': return ring(lang, 'band');
    case 'hem': return hemSection(lang);
    case 'waistCasing': return casing(lang, false);
    case 'waistbandElastic':
    case 'waistDrawstring': return casing(lang, true);
    case 'ankleCuffs': return ring(lang, 'cuff');
    case 'hatCrown': return hatCrown(lang);
    case 'hatBrim': return hatBrim(lang);
    case 'scarfSew': return scarf(lang);
    case 'toteBag': return tote(lang);
    case 'apronStraps': return apronStrap(lang);
    case 'pocketBags': return joinDetail(lang, tr(lang, 'pocket bag', 'ჯიბის ტომარა'), tr(lang, 'front leg', 'წინა ტოტი'));
    case 'crotch':
    case 'trouserSides':
    case 'sidePanels':
    case 'skirtSides':
    case 'shoulders':
    case 'sides':
    case 'sidesNoSleeve':
    case 'sleeves':
    case 'neckband':
    case 'binding':
    case 'facing':
    case 'apronHems':
    case 'press':
      return garmentDiagram(spec, key);
    default: return garmentDiagram(spec, 'press');
  }
}

/** Which diagram belongs to a step: matched on the library text, so a step the admin rewrote simply has no illustration. */
export function stepKeyFor(step: { en: string }): string | null {
  const hit = Object.entries(STEP).find(([, v]) => v.en === step.en);
  return hit ? hit[0] : null;
}
