/**
 * Sewing pattern studio — derives the PatternDiagramSpec from the real pattern: piece ids, cut data, edge kinds and the
 * middle-size outlines, or imported DXF/SVG contours.
 * Exports: deriveDiagramSpec, diagramSpecForPattern, withImportedContours, DiagramPieceInput, SET_COMPONENTS,
 * GARMENT_SILHOUETTE.
 *
 * Every piece id has exactly one rule (PIECE_RULES). A piece no rule knows lands in `unmappedPieces` and validate.ts flags
 * it, so a piece added to a block without teaching the diagram about it fails the tests instead of vanishing from the
 * cover. The closure comes from the front contour (centre edge on a fold = pullover, a seam = an opening) refined by the
 * pattern's construction steps ('zip' / 'buttons' in guideText.STEP_ORDER) — never from the marketing label.
 */
import { buildPieces } from '../garments';
import { bbox, flatten, polyLength } from '../geometry';
import { STEP_ORDER } from '../guideText';
import { sizesFor } from '../sizes';
import type { GarmentType, OutlineEdge, PatternSpec, PieceDef, Point } from '../types';
import { contourFromEdges, contourFromPoints } from './contours';
import type { ContourRole, DiagramContour, DiagramSilhouette, PatternDiagramSpec, PocketKind, PocketPlacement, StrapSpec } from './types';

export interface DiagramPieceInput {
  id: string;
  cut: PieceDef['cut'];
  edges?: OutlineEdge[]; // block piece: exact runs and edge kinds
  contour?: Point[]; // imported outline (DXF / SVG, mm, y down), used when there are no edges
  source?: 'dxf' | 'svg';
}

/** The garments a set is made of (drawn as one outfit, validated garment by garment). */
export const SET_COMPONENTS: Partial<Record<GarmentType, { top: GarmentType; bottoms: GarmentType }>> = {
  tracksuit: { top: 'sweatshirt', bottoms: 'joggers' },
};

/** The body each garment of the catalogue must be drawn with; validate.ts flags a pattern whose pieces say otherwise. */
export const GARMENT_SILHOUETTE: Record<GarmentType, DiagramSilhouette> = {
  tshirt: 'top', dress: 'top', hoodie: 'top', vest: 'top', jacket: 'top', shirt: 'top', sweatshirt: 'top',
  trousers: 'bottoms', shorts: 'bottoms', joggers: 'bottoms', skirt: 'skirt', apron: 'apron', tote: 'bag', hat: 'hat',
  scarf: 'scarf', tracksuit: 'set',
};

interface Dims {
  w: number;
  h: number;
  short: number;
}

interface Draft {
  spec: PatternDiagramSpec;
  silhouettes: Set<DiagramSilhouette>;
  placket: number;
  collarH: number;
  standH: number;
  elasticW: number;
  drawstring: boolean;
  hat: { crown?: number; brimOuter?: number; side?: number };
}

type Layout = 'torso' | 'leg' | 'skirt' | 'apron' | 'panel';
type Part = 'top' | 'bottoms' | 'any';
interface Rule {
  part: Part;
  body?: DiagramSilhouette; // body pieces decide the silhouette (router key)
  apply: (d: Draft, p: DiagramPieceInput, m: Dims) => void;
}

const outline = (p: DiagramPieceInput): Point[] => (p.edges ? flatten(p.edges).pts : p.contour ?? []);

function dims(p: DiagramPieceInput): Dims {
  const b = bbox(outline(p));
  return { w: b.w, h: b.h, short: Math.min(b.w, b.h) };
}

function contourOf(p: DiagramPieceInput, layout: Layout, half: boolean): DiagramContour | undefined {
  if (p.edges) return contourFromEdges(p.edges, layout, half);
  if (p.contour && p.contour.length >= 3) return contourFromPoints(p.contour, { half, source: p.source ?? 'dxf' });
  return undefined;
}

/** Centre edge of a half piece: a fold (pullover) or a seam (an opening). Imported outlines fall back to the cut data. */
function isOpenCentre(p: DiagramPieceInput): boolean {
  const centre = p.edges?.find((e) => e.pts.length >= 2 && e.pts.every((q) => Math.abs(q.x) < 0.5));
  if (centre) return centre.kind !== 'fold';
  return !p.cut.onFold && p.cut.mirror === true;
}

const setBody = (roles: ContourRole[], layout: Layout, half: boolean) => (d: Draft, p: DiagramPieceInput) => {
  const c = contourOf(p, layout, half);
  if (c) for (const r of roles) d.spec.contours[r] = c;
};
const addPocket = (kind: PocketKind, placement: PocketPlacement, count: (p: DiagramPieceInput) => number) => (d: Draft, p: DiagramPieceInput, m: Dims) => {
  d.spec.pockets.push({ kind, placement, count: count(p), widthMm: m.w, heightMm: m.h, pieceId: p.id });
};
const addStrap = (kind: StrapSpec['kind']) => (d: Draft, p: DiagramPieceInput, m: Dims) => {
  d.spec.straps.push({ kind, lengthMm: Math.max(m.w, m.h), widthMm: m.short, count: p.cut.count });
};
const neck = (finish: PatternDiagramSpec['neckFinish'], depth: (m: Dims) => number) => (d: Draft, _p: DiagramPieceInput, m: Dims) => {
  d.spec.neckFinish = finish;
  d.spec.neckDepthMm = depth(m);
};

const PIECE_RULES: Record<string, Rule> = {
  // tops
  front: {
    part: 'top',
    body: 'top',
    apply: (d, p) => {
      setBody(['front'], 'torso', true)(d, p);
      d.spec.openFront = isOpenCentre(p);
    },
  },
  back: { part: 'top', body: 'top', apply: setBody(['back'], 'torso', true) },
  sleeve: { part: 'top', apply: setBody(['sleeve'], 'panel', false) },
  hood: { part: 'top', apply: (d, p, m) => (d.spec.hood = { heightMm: m.h, depthMm: m.w, panels: p.cut.count }) },
  pocket: { part: 'top', apply: addPocket('kangaroo', 'front', () => 1) },
  'welt-pocket': { part: 'top', apply: addPocket('welt', 'front', (p) => p.cut.count) },
  'breast-pocket': { part: 'top', apply: addPocket('breast', 'front', () => 1) },
  cuff: { part: 'top', apply: (d, _p, m) => (d.spec.sleeves = { ...d.spec.sleeves, cuff: 'rib', cuffDepthMm: m.short / 2 }) },
  'shirt-cuff': { part: 'top', apply: (d, _p, m) => (d.spec.sleeves = { ...d.spec.sleeves, cuff: 'shirt', cuffDepthMm: m.short }) },
  'hem-band': { part: 'top', apply: (d, _p, m) => (d.spec.hemband = { depthMm: m.short / 2 }) },
  'neck-band': { part: 'top', apply: neck('rib-band', (m) => m.short / 2) },
  'neck-binding': { part: 'top', apply: neck('binding', (m) => m.short / 2) },
  'bias-binding': {
    part: 'top',
    apply: (d, p, m) => {
      neck('binding', (mm) => Math.min(mm.short / 2, 12))(d, p, m);
      d.spec.armholeBinding = true;
    },
  },
  'armhole-binding': { part: 'top', apply: (d) => (d.spec.armholeBinding = true) },
  'vest-facing': { part: 'top', apply: neck('facing', () => 0) },
  collar: { part: 'top', apply: (d, _p, m) => (d.collarH = m.short) },
  'collar-stand': { part: 'top', apply: (d, _p, m) => (d.standH = m.short) },
  placket: { part: 'top', apply: (d, _p, m) => (d.placket = m.short) },
  // bottoms
  'leg-front': { part: 'bottoms', body: 'bottoms', apply: setBody(['legFront'], 'leg', true) },
  'leg-back': { part: 'bottoms', body: 'bottoms', apply: setBody(['legBack'], 'leg', true) },
  waistband: { part: 'bottoms', apply: (d, _p, m) => (d.spec.waist = { kind: 'waistband', depthMm: m.short / 2, elastic: false, drawstring: false }) },
  elastic: { part: 'bottoms', apply: (d, _p, m) => (d.elasticW = m.short) },
  drawstring: { part: 'bottoms', apply: (d) => (d.drawstring = true) },
  'ankle-cuff': { part: 'bottoms', apply: (d, _p, m) => (d.spec.ankleCuffs = { depthMm: m.short / 2 }) },
  'side-panel': { part: 'bottoms', apply: (d, _p, m) => (d.spec.sidePanels = { widthMm: m.short }) },
  'pocket-bag': { part: 'bottoms', apply: addPocket('in-seam', 'side', (p) => Math.max(1, Math.round(p.cut.count / 2))) },
  'skirt-front': { part: 'bottoms', body: 'skirt', apply: setBody(['front'], 'skirt', true) },
  'skirt-back': { part: 'bottoms', body: 'skirt', apply: setBody(['back'], 'skirt', true) },
  // accessories
  'apron-body': { part: 'any', body: 'apron', apply: setBody(['front', 'back'], 'apron', true) },
  'neck-strap': { part: 'any', apply: addStrap('neck-strap') },
  'waist-tie': { part: 'any', apply: addStrap('waist-tie') },
  'apron-pocket': { part: 'any', apply: addPocket('patch', 'front', () => 1) },
  'bag-panel': { part: 'any', body: 'bag', apply: setBody(['front', 'back'], 'panel', false) },
  strap: { part: 'any', apply: addStrap('handle') },
  'inner-pocket': { part: 'any', apply: addPocket('inner', 'inside', () => 1) },
  'scarf-panel': { part: 'any', body: 'scarf', apply: setBody(['front', 'back'], 'panel', false) },
  'scarf-tab': { part: 'any', apply: addStrap('tab') },
  crown: { part: 'any', body: 'hat', apply: (d, _p, m) => (d.hat.crown = m.w / 2) },
  brim: { part: 'any', body: 'hat', apply: (d, _p, m) => (d.hat.brimOuter = m.w / 2) },
  'hat-side': { part: 'any', apply: (d, _p, m) => (d.hat.side = m.short) },
};

function emptySpec(garment: GarmentType): PatternDiagramSpec {
  return {
    garmentType: garment,
    silhouette: GARMENT_SILHOUETTE[garment],
    closure: 'none',
    openFront: false,
    buttons: null,
    neckFinish: 'none',
    neckDepthMm: 0,
    armholeBinding: false,
    hood: null,
    collar: null,
    pockets: [],
    sleeves: { kind: 'none', cuff: 'none', cuffDepthMm: 0 },
    hemband: null,
    waist: null,
    ankleCuffs: null,
    sidePanels: null,
    straps: [],
    hat: null,
    contours: {},
    parts: [],
    unmappedPieces: [],
  };
}

function deriveOne(garment: GarmentType, pieces: DiagramPieceInput[], steps: readonly string[]): PatternDiagramSpec {
  const d: Draft = { spec: emptySpec(garment), silhouettes: new Set(), placket: 0, collarH: 0, standH: 0, elasticW: 0, drawstring: false, hat: {} };
  for (const p of pieces) {
    const rule = PIECE_RULES[p.id];
    if (!rule) {
      d.spec.unmappedPieces.push(p.id);
      continue;
    }
    if (rule.body) d.silhouettes.add(rule.body);
    rule.apply(d, p, dims(p));
  }
  const s = d.spec;
  // One body kind -> that renderer. None (or a mix) keeps the catalogue silhouette and validate.ts reports the mismatch.
  if (d.silhouettes.size === 1) s.silhouette = [...d.silhouettes][0];

  if (s.openFront) s.closure = d.placket > 0 || steps.includes('buttons') ? 'buttons' : steps.includes('zip') ? 'zip' : 'none';
  if (s.closure === 'buttons') {
    const front = s.contours.front;
    const len = front?.runs?.centre ? polyLength(front.runs.centre) : front ? bbox(front.pts).h : 0;
    s.buttons = { count: Math.min(10, Math.max(4, Math.round(len / 95))), placketWidthMm: d.placket };
  }
  // A zip runs up the centre front, so a kangaroo pocket on a zip front is sewn as two halves.
  if (s.closure === 'zip') s.pockets = s.pockets.map((p) => (p.kind === 'kangaroo' ? { ...p, kind: 'split-kangaroo', count: 2 } : p));
  if (d.collarH > 0) s.collar = d.standH > 0 ? { kind: 'shirt', heightMm: d.collarH, standMm: d.standH } : { kind: 'stand', heightMm: d.collarH, standMm: 0 };

  const sleeve = s.contours.sleeve;
  const front = s.contours.front;
  if (sleeve && front) s.sleeves = { ...s.sleeves, kind: bbox(sleeve.pts).h >= 0.75 * bbox(front.pts).h ? 'long' : 'short' };

  if (d.elasticW > 0 || d.drawstring) {
    // No waistband piece (skirt): the waist edge is turned into a casing one elastic width + 5 mm deep.
    const w = s.waist ?? { kind: 'casing' as const, depthMm: d.elasticW + 5, elastic: false, drawstring: false };
    s.waist = { ...w, elastic: d.elasticW > 0, drawstring: d.drawstring };
  }
  const { crown, brimOuter, side } = d.hat;
  if (crown && brimOuter && side) s.hat = { crownRadiusMm: crown, sideHeightMm: side, brimWidthMm: Math.max(brimOuter - crown, 0) };
  return s;
}

/** The diagram spec of a pattern given as the pieces of ONE size (block pieces, or imported contours). */
export function deriveDiagramSpec(input: { garment: GarmentType; pieces: DiagramPieceInput[]; steps?: readonly string[] }): PatternDiagramSpec {
  const { garment, pieces } = input;
  const bodies = new Set(pieces.flatMap((p) => PIECE_RULES[p.id]?.body ?? []));
  if (bodies.has('top') && bodies.has('bottoms')) {
    // A set: each garment gets its own spec (and its own construction steps); unknown pieces stay with the bottoms.
    const comp = SET_COMPONENTS[garment] ?? { top: garment, bottoms: garment };
    const top = deriveOne(comp.top, pieces.filter((p) => PIECE_RULES[p.id]?.part === 'top'), STEP_ORDER[comp.top]);
    const bottoms = deriveOne(comp.bottoms, pieces.filter((p) => PIECE_RULES[p.id]?.part !== 'top'), STEP_ORDER[comp.bottoms]);
    return { ...emptySpec(garment), silhouette: 'set', parts: [top, bottoms] };
  }
  return deriveOne(garment, pieces, input.steps ?? STEP_ORDER[garment]);
}

/** The diagram spec of a generated pattern: the pieces of its middle size, as the cover sketch has always used. */
export function diagramSpecForPattern(spec: Pick<PatternSpec, 'garment' | 'range' | 'sizes'>): PatternDiagramSpec {
  const sizes = sizesFor(spec.range, spec.sizes);
  const mid = sizes[Math.floor((sizes.length - 1) / 2)];
  return deriveDiagramSpec({ garment: spec.garment, pieces: buildPieces(spec.garment, mid).map((p) => ({ id: p.id, cut: p.cut, edges: p.edges })) });
}

/**
 * Replaces body contours with imported DXF/SVG outlines (mm, y down). Torso, leg, skirt and apron outlines must be HALF
 * pieces (centre on the fold / opening edge), as they are on a pattern sheet; bag and scarf panels are whole pieces.
 * Runs are recomputed from landmarks, so the views follow the imported shape.
 */
export function withImportedContours(spec: PatternDiagramSpec, imported: Partial<Record<ContourRole, { pts: Point[]; source: 'dxf' | 'svg' }>>): PatternDiagramSpec {
  const whole = spec.silhouette === 'bag' || spec.silhouette === 'scarf';
  const contours = { ...spec.contours };
  for (const [role, c] of Object.entries(imported) as [ContourRole, { pts: Point[]; source: 'dxf' | 'svg' }][]) {
    contours[role] = contourFromPoints(c.pts, { half: role !== 'sleeve' && !whole, source: c.source });
  }
  return { ...spec, contours };
}
