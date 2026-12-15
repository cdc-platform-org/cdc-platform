/**
 * Sewing pattern studio — vector technical illustrations for the numbered construction steps (like the diagrams of a
 * commercial pattern booklet). One diagram per step key, drawn as Prim[] inside a 60 × 42 mm frame.
 * Exports: stepDiagram, DIAGRAM_W, DIAGRAM_H, legendPrims.
 *
 * Visual language (explained by the legend line above the steps): right side of the fabric is shaded, the wrong side is
 * light grey, red dashes are stitching, black arrows show direction, the red thick dashes mark the seam of THIS step.
 * Garment steps highlight the real seam on the pattern's own front flat sketch (shoulder, side, armhole, hem, ...);
 * detail steps (pockets, zip, collar, hem, elastic, brim, ...) are schematic close-ups.
 */
import { transformPrims, type Prim, type Style } from './drawing';
import { flatSketchMarks, primsBox } from './flatSketch';
import { P } from './geometry';
import { STEP } from './guideText';
import type { PatternSpec, Point } from './types';

export const DIAGRAM_W = 60;
export const DIAGRAM_H = 42;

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
const THIN: Style = { stroke: INK, width: 0.3 };

const poly = (pts: Point[], style: Style, closed = false): Prim => ({ t: 'poly', pts, closed, style });
const rect = (x: number, y: number, w: number, h: number, style: Style): Prim => ({ t: 'rect', x, y, w, h, style });
const label = (x: number, y: number, text: string, size = 2.5, anchor: 'start' | 'middle' | 'end' = 'middle', color = MUTED): Prim => ({ t: 'text', x, y, size, text, anchor, color });
const circle = (cx: number, cy: number, r: number, style: Style, n = 28): Prim => poly(Array.from({ length: n }, (_, i) => P(cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI))), style, true);

function arrow(a: Point, b: Point, color = INK, w = 0.45): Prim[] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const h = 2.2;
  const wing = (s: number) => P(b.x - h * Math.cos(ang + s * 0.45), b.y - h * Math.sin(ang + s * 0.45));
  return [poly([a, b], { stroke: color, width: w }), poly([wing(1), b, wing(-1)], { stroke: color, width: w })];
}

export function legendPrims(x: number, y: number): Prim[] {
  return [
    rect(x, y - 2.6, 5, 3, RSF),
    label(x + 6.5, y, 'RS right side · სწორი მხარე', 2.8, 'start'),
    rect(x + 52, y - 2.6, 5, 3, WSF),
    label(x + 58.5, y, 'WS wrong side · უკუღმა მხარე', 2.8, 'start'),
    poly([P(x + 108, y - 1), P(x + 116, y - 1)], ST),
    label(x + 118, y, 'stitch · ნაკერი', 2.8, 'start'),
    poly([P(x + 143, y - 1), P(x + 151, y - 1)], HI),
    label(x + 153, y, 'this step · ეს ეტაპი', 2.8, 'start'),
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
  press: [],
};

const TROUSER_STEPS = new Set(['crotch', 'trouserSides', 'sidePanels', 'waistDrawstring', 'ankleCuffs', 'pocketBags']);

function garmentDiagram(spec: PatternSpec, key: string): Prim[] {
  // A tracksuit's flat is its sweatshirt; the trouser steps are drawn on the joggers flat instead.
  const flatSpec = spec.garment === 'tracksuit' && TROUSER_STEPS.has(key) ? { ...spec, garment: 'joggers' as const } : spec;
  const { prims, marks } = flatSketchMarks(flatSpec, 'front');
  const box = primsBox(prims);
  const k = Math.min((DIAGRAM_W - 6) / Math.max(box.w, 1), (DIAGRAM_H - 6) / Math.max(box.h, 1));
  const dx = DIAGRAM_W / 2 - ((box.minX + box.maxX) / 2) * k;
  const dy = DIAGRAM_H / 2 - ((box.minY + box.maxY) / 2) * k;
  // Re-colour the flat: shaded right side with a light outline.
  const tinted = prims.map((p): Prim => (p.t === 'poly' && p.style.fill ? { ...p, style: { ...p.style, fill: RS, stroke: RS_LINE, width: 0.4 } } : p));
  const out = transformPrims(tinted, k, dx, dy);
  const tp = (q: Point) => P(q.x * k + dx, q.y * k + dy);
  for (const name of MARKS[key] ?? []) for (const line of marks[name] ?? []) out.push(poly(line.map(tp), HI, name === 'outline'));
  if (key === 'press') {
    out.push(poly([P(46, 8), P(50, 13), P(57, 4)], { stroke: '#16a34a', width: 1.2 }));
  }
  return out;
}

// ---- schematic close-ups ---------------------------------------------------------------------------------------------------
const layout = (): Prim[] => [
  rect(4, 4, 52, 34, RSF),
  poly([P(4, 4), P(4, 38)], { stroke: STITCH, width: 0.8, dash: [3, 1.5] }),
  label(7, 41.5, 'fold · ნაკეცი', 2.4, 'start', STITCH),
  label(56, 41.5, 'selvedge · კიდე', 2.4, 'end'),
  poly([P(8, 10), P(26, 8), P(30, 22), P(8, 26)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  poly([P(8, 28), P(24, 28), P(24, 36), P(8, 36)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  poly([P(34, 8), P(50, 8), P(46, 24), P(34, 24)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  poly([P(32, 28), P(52, 28), P(52, 36), P(32, 36)], { stroke: INK, width: 0.35, fill: '#ffffff' }, true),
  ...arrow(P(15, 12), P(15, 22), INK, 0.4),
  ...arrow(P(40, 10), P(40, 21), INK, 0.4),
  ...arrow(P(42, 29.5), P(42, 34.5), INK, 0.4),
  label(30, 3, 'grainline parallel to selvedge', 2.4),
];

const fuse = (): Prim[] => [
  rect(6, 10, 30, 24, WSF),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => poly([P(6, 10 + i * 3 + 2), P(6 + Math.min(30, 24 - i * 3 + 6), 10 + i * 3 + 2 - Math.min(30, 24 - i * 3 + 6) * 0.0)], { stroke: WS_LINE, width: 0.2 })),
  label(21, 39, 'interfacing on WS · ფლიზელინი უკუღმა მხარეს', 2.3),
  poly([P(36, 16), P(54, 16), P(56, 24), P(36, 26)], { stroke: INK, width: 0.45, fill: '#e5e7eb' }, true),
  poly([P(38, 16), P(40, 11), P(50, 11), P(52, 16)], { stroke: INK, width: 0.45 }),
  ...arrow(P(46, 7), P(46, 13), STITCH, 0.5),
  label(46, 5, 'press', 2.5, 'middle', STITCH),
];

// Two layers stitched right sides together (cross-section / perspective strip).
function joinDetail(a: string, b: string): Prim[] {
  return [
    poly([P(6, 24), P(46, 24), P(54, 14), P(14, 14)], RSF, true),
    poly([P(6, 28), P(46, 28), P(46, 24), P(6, 24)], { stroke: RS_LINE, width: 0.3, fill: '#a5b4fc' }, true),
    poly([P(6, 12), P(46, 12), P(54, 2), P(14, 2)], WSF, true),
    poly([P(12, 21), P(52, 21)], ST),
    ...arrow(P(14, 33), P(48, 33), STITCH, 0.6),
    label(30, 38.5, 'RS together · სწორი მხარეები ერთმანეთისკენ', 2.4),
    label(5, 8, a, 2.4, 'start'),
    label(5, 20, b, 2.4, 'start'),
  ];
}

function patchPocket(): Prim[] {
  return [
    rect(6, 3, 48, 36, RSF),
    rect(19, 13, 22, 20, { stroke: INK, width: 0.4, fill: '#ffffff' }),
    poly([P(20.5, 19), P(20.5, 31.5), P(39.5, 31.5), P(39.5, 19)], ST),
    poly([P(19, 15.5), P(41, 15.5)], ST),
    poly([P(19, 17), P(41, 17)], ST),
    ...arrow(P(12, 14), P(12, 30), INK, 0.4),
    label(30, 11.5, 'hem the top first · ჯერ ზედა კიდე', 2.2),
  ];
}

const weltPocket = (): Prim[] => [
  rect(6, 3, 48, 36, RSF),
  rect(18, 17, 24, 3.2, { stroke: INK, width: 0.45, fill: '#4338ca' }),
  rect(16, 14, 28, 9, { stroke: STITCH, width: 0.5, dash: [1.5, 1] }),
  rect(17, 21, 26, 5, WSF),
  label(30, 33, 'cut the slot · welt · ტომარა', 2.4),
  ...arrow(P(10, 30), P(10, 22), INK, 0.4),
];

function kangaroo(spec: PatternSpec): Prim[] {
  const base = garmentDiagram(spec, 'press').filter((p) => !(p.t === 'poly' && p.style.stroke === '#16a34a'));
  return [
    ...base,
    poly([P(18, 26), P(42, 26), P(46, 36), P(14, 36)], { stroke: INK, width: 0.45, fill: '#e0e7ff' }, true),
    poly([P(18, 26), P(14, 36)], ST),
    poly([P(42, 26), P(46, 36)], ST),
    ...arrow(P(10, 24), P(15.5, 33), STITCH, 0.5),
    ...arrow(P(50, 24), P(44.5, 33), STITCH, 0.5),
  ];
}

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

const buttons = (): Prim[] => [
  rect(8, 3, 22, 36, RSF),
  rect(30, 3, 22, 36, WSF),
  ...[8, 17, 26, 35].flatMap((y) => [poly([P(12, y), P(24, y)], { stroke: INK, width: 0.7 }), circle(40, y, 2.2, { stroke: INK, width: 0.4, fill: '#ffffff' }, 14), poly([P(39, y), P(41, y)], { stroke: INK, width: 0.25 })]),
  label(18, 41, 'buttonholes', 2.3),
  label(41, 41, 'buttons', 2.3),
];

const hoodDiagram = (): Prim[] => [
  poly([P(10, 38), P(10, 12), P(20, 4), P(36, 3), P(48, 12), P(48, 38)], RSF, true),
  poly([P(36, 3), P(48, 12), P(48, 38)], HI),
  ...arrow(P(52, 10), P(52, 30), STITCH, 0.5),
  label(29, 41, 'sew the curved back seam · უკანა მრუდი', 2.3),
  poly([P(10, 12), P(20, 4)], { stroke: INK, width: 0.5, dash: [1, 1] }),
  label(14, 9, 'face', 2.2, 'end'),
];

const collar = (stand: boolean): Prim[] => [
  poly(Array.from({ length: 21 }, (_, i) => P(30 + 20 * Math.cos(Math.PI * (i / 20)), 14 + 14 * Math.sin(Math.PI * (i / 20)))), RSF),
  poly(Array.from({ length: 21 }, (_, i) => P(30 + 22 * Math.cos(Math.PI * (i / 20)), 12 + 17 * Math.sin(Math.PI * (i / 20)))), { stroke: RS_LINE, width: 0.4 }),
  poly([P(10, 14), P(8, 11), P(14, 6), P(30, 4), P(46, 6), P(52, 11), P(50, 14)], { stroke: INK, width: 0.45, fill: '#ffffff' }, true),
  poly([P(11, 14), P(31, 14), P(49, 14)], HI),
  ...(stand ? [rect(12, 15.5, 36, 3.5, { stroke: INK, width: 0.4, fill: '#e0e7ff' }), circle(30, 17.2, 1, { stroke: INK, width: 0.3, fill: '#ffffff' }, 10)] : []),
  ...arrow(P(10, 35), P(50, 35), STITCH, 0.5),
  label(30, 40.5, stand ? 'collar + stand to the neckline · საყელო სადგართან ერთად' : 'collar to the neckline · საყელო ყელზე', 2.2),
];

const ring = (kind: 'cuff' | 'band'): Prim[] => [
  poly([P(8, 4), P(52, 4), P(48, 22), P(12, 22)], RSF, true),
  rect(11, 22, 38, 9, { stroke: INK, width: 0.4, fill: '#e5e7eb' }),
  ...Array.from({ length: 12 }, (_, i) => poly([P(14 + i * 3, 22), P(14 + i * 3, 31)], { stroke: WS_LINE, width: 0.25 })),
  poly([P(12, 22), P(48, 22)], ST),
  ...arrow(P(8, 36), P(14, 36), INK, 0.45),
  ...arrow(P(52, 36), P(46, 36), INK, 0.45),
  label(30, 38.5, kind === 'cuff' ? 'rib ring on the sleeve · რიბანა სახელოზე' : 'rib ring on the hem · რიბანა ბოლოზე', 2.3),
  label(30, 41.5, 'stretch slightly · ოდნავ გაჭიმეთ', 2.2),
];

// Hem turned twice, seen in section.
const hemSection = (): Prim[] => [
  rect(4, 12, 52, 3, RSF),
  rect(4, 15, 24, 3, WSF),
  rect(4, 18, 24, 3, RSF),
  poly([P(4, 24), P(28, 24)], { stroke: MUTED, width: 0.3, dash: [1, 1] }),
  poly([P(10, 17), P(52, 17)], ST),
  poly([P(10, 19), P(52, 19)], ST),
  ...arrow(P(30, 9), P(14, 9), INK, 0.45),
  label(46, 8, '1st turn · 2nd turn', 2.4, 'middle'),
  label(32, 30, 'topstitch / twin needle · ორმაგი ნემსი', 2.4),
  label(32, 35, 'then press · გააუთოვეთ', 2.4, 'middle', STITCH),
];

const casing = (waistband: boolean): Prim[] => [
  rect(4, 8, 52, 3, RSF),
  rect(4, 11, 52, waistband ? 8 : 6, WSF),
  poly([P(4, waistband ? 19 : 17), P(52, waistband ? 19 : 17)], ST),
  poly([P(8, 14.5), P(14, 12.5), P(20, 14.5), P(26, 12.5), P(32, 14.5), P(38, 12.5), P(44, 14.5), P(50, 12.5)], { stroke: '#16a34a', width: 0.8 }),
  ...arrow(P(10, 27), P(46, 27), STITCH, 0.5),
  label(30, 33, waistband ? 'band folded over the waist edge · ქამარი' : 'casing for the elastic · ტუნელი რეზინისთვის', 2.3),
  label(30, 38, 'leave a 4 cm gap · 4 სმ ღია', 2.3, 'middle', STITCH),
];

const hatCrown = (): Prim[] => [
  circle(30, 21, 17, RSF, 36),
  circle(30, 21, 11, { stroke: STITCH, width: 0.5, dash: [1.5, 1], fill: '#e0e7ff' }, 36),
  ...[0, 90, 180, 270].map((a) => poly([P(30 + 11 * Math.cos((a * Math.PI) / 180), 21 + 11 * Math.sin((a * Math.PI) / 180)), P(30 + 17 * Math.cos((a * Math.PI) / 180), 21 + 17 * Math.sin((a * Math.PI) / 180))], { stroke: INK, width: 0.5 })),
  label(30, 22, 'crown', 2.6),
  label(30, 41, 'match the 4 marks · 4 ნიშნული', 2.3),
];

const hatBrim = (): Prim[] => [
  poly([...Array.from({ length: 21 }, (_, i) => P(30 + 24 * Math.cos(Math.PI + Math.PI * (i / 20)), 32 + 28 * Math.sin(Math.PI + Math.PI * (i / 20)))), ...Array.from({ length: 21 }, (_, i) => P(30 + 12 * Math.cos(2 * Math.PI - Math.PI * (i / 20)), 32 + 14 * Math.sin(2 * Math.PI - Math.PI * (i / 20))))], RSF, true),
  ...[19, 21.5].map((r) => poly(Array.from({ length: 21 }, (_, i) => P(30 + r * Math.cos(Math.PI + Math.PI * (i / 20)), 32 + r * 1.17 * Math.sin(Math.PI + Math.PI * (i / 20)))), ST)),
  label(30, 38, 'brim: rows of topstitching · არშია', 2.4),
];

const scarf = (): Prim[] => [
  rect(4, 8, 52, 14, RSF),
  poly([P(4, 22), P(18, 22)], ST),
  poly([P(36, 22), P(56, 22)], ST),
  poly([P(18, 22), P(36, 22)], { stroke: '#16a34a', width: 1.2 }),
  poly([P(4, 8), P(56, 8), P(56, 22)], ST),
  label(27, 27, '15 cm gap · ღია ადგილი', 2.4, 'middle', '#16a34a'),
  ...arrow(P(46, 34), P(24, 34), INK, 0.45),
  label(30, 40, 'turn right side out · გადაატრიალეთ', 2.4),
];

const tote = (): Prim[] => [
  rect(12, 12, 36, 28, RSF),
  poly([P(12, 12), P(20, 3), P(22, 12)], { stroke: INK, width: 0.7 }),
  poly([P(38, 12), P(40, 3), P(48, 12)], { stroke: INK, width: 0.7 }),
  poly([P(14, 12), P(14, 38), P(46, 38), P(46, 12)], ST),
  poly([P(12, 40), P(16, 36), P(16, 40)], { stroke: STITCH, width: 0.5 }, true),
  poly([P(48, 40), P(44, 36), P(44, 40)], { stroke: STITCH, width: 0.5 }, true),
  label(30, 24, 'sides + bottom', 2.5),
];

const apronStrap = (): Prim[] => [
  rect(4, 14, 52, 6, RSF),
  poly([P(4, 14), P(4, 20)], ST),
  poly([P(4, 20), P(56, 20)], ST),
  poly([P(56, 14), P(56, 20)], { stroke: MUTED, width: 0.3, dash: [1, 1] }),
  ...arrow(P(30, 30), P(30, 24), INK, 0.45),
  label(30, 36, 'sew long edge + one end, turn · გადაატრიალეთ', 2.3),
];

export function stepDiagram(key: string, spec: PatternSpec): Prim[] {
  switch (key) {
    case 'prep': return layout();
    case 'interfacing': return fuse();
    case 'patchPocket': return patchPocket();
    case 'weltPocket': return weltPocket();
    case 'kangaroo': return kangaroo(spec);
    case 'zip': return zip();
    case 'buttons': return buttons();
    case 'hood': return hoodDiagram();
    case 'collarJacket': return collar(false);
    case 'collarShirt': return collar(true);
    case 'cuffs': return ring('cuff');
    case 'shirtCuffs': return ring('cuff');
    case 'hemBand': return ring('band');
    case 'hem': return hemSection();
    case 'waistCasing': return casing(false);
    case 'waistbandElastic':
    case 'waistDrawstring': return casing(true);
    case 'ankleCuffs': return ring('cuff');
    case 'hatCrown': return hatCrown();
    case 'hatBrim': return hatBrim();
    case 'scarfSew': return scarf();
    case 'toteBag': return tote();
    case 'apronStraps': return apronStrap();
    case 'pocketBags': return joinDetail('pocket bag · ჯიბის ტომარა', 'front leg · წინა ტოტი');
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
