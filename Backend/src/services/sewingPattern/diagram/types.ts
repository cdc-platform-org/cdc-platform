/**
 * Sewing pattern studio — PatternDiagramSpec: the typed description the front/back technical flats are drawn from.
 * Exports: PatternDiagramSpec and its parts (closure, hood, collar, pockets, sleeves, bands, waist, straps, contours),
 * GarmentView, GarmentViews, DiagramIssue.
 *
 * The spec is DERIVED from the real pattern (derive.ts: piece ids, cut data, edge kinds and the middle-size contours) or
 * fed with imported DXF/SVG contours, so a cover view can never show a feature the pattern does not have, or miss one it
 * has. render.ts routes on `silhouette` (never on a generic fallback); validate.ts checks the garment's required features
 * and that every declared feature was really drawn in the view it belongs to.
 */
import type { Prim } from '../drawing';
import type { GarmentType, Point } from '../types';

export type ViewSide = 'front' | 'back';

/** Router key: which body renderer draws the garment. Derived from the contours present, not from the garment label. */
export type DiagramSilhouette = 'top' | 'bottoms' | 'skirt' | 'apron' | 'bag' | 'hat' | 'scarf' | 'set';

export type Closure = 'none' | 'zip' | 'buttons';
export type NeckFinish = 'none' | 'rib-band' | 'binding' | 'facing';
export type CollarKind = 'stand' | 'shirt';
export type SleeveKind = 'none' | 'short' | 'long';
export type CuffKind = 'none' | 'rib' | 'shirt';
export type PocketKind = 'kangaroo' | 'split-kangaroo' | 'welt' | 'breast' | 'patch' | 'in-seam' | 'inner';
export type PocketPlacement = 'front' | 'side' | 'inside';

export interface PocketSpec {
  kind: PocketKind;
  placement: PocketPlacement;
  count: number; // pockets on the garment (not cut pieces)
  widthMm: number;
  heightMm: number;
  pieceId: string;
}

export interface HoodSpec {
  heightMm: number; // hood side piece, neck seam to crown
  depthMm: number; // hood side piece, face edge to back seam
  panels: number; // 2 = a centre-back seam shows on the back view
}

export interface CollarSpec {
  kind: CollarKind;
  heightMm: number; // collar (fall) height
  standMm: number; // shirt collar stand; 0 for a one-piece stand collar
}

export interface ButtonsSpec {
  count: number;
  placketWidthMm: number; // 0 = buttons on a facing edge, no separate placket strip
}

export interface BandSpec {
  depthMm: number; // finished depth of a folded rib band / binding
}

export interface SleeveSpec {
  kind: SleeveKind;
  cuff: CuffKind;
  cuffDepthMm: number;
}

export interface WaistSpec {
  kind: 'casing' | 'waistband';
  depthMm: number;
  elastic: boolean;
  drawstring: boolean;
}

export interface StrapSpec {
  kind: 'handle' | 'neck-strap' | 'waist-tie' | 'tab';
  lengthMm: number;
  widthMm: number;
  count: number;
}

export interface HatSpec {
  crownRadiusMm: number;
  sideHeightMm: number;
  brimWidthMm: number;
}

/** Named runs of an outline. Block pieces know them from their edges; imported contours get them from landmarks. */
export type RunName = 'neck' | 'shoulder' | 'armhole' | 'side' | 'hem' | 'centre' | 'waist' | 'inseam' | 'crotch' | 'top' | 'bib';

export interface DiagramContour {
  pts: Point[]; // closed sewing line (mm, y down, clockwise on screen), middle size
  half: boolean; // half of a symmetric garment drawn to the centre line x = 0: mirror it for the whole view
  source: 'block' | 'dxf' | 'svg';
  runs?: Partial<Record<RunName, Point[]>>;
}

export type ContourRole = 'front' | 'back' | 'sleeve' | 'legFront' | 'legBack';

export interface PatternDiagramSpec {
  garmentType: GarmentType;
  silhouette: DiagramSilhouette;
  openFront: boolean; // the front's centre edge is a seam (an opening), not a fold
  closure: Closure;
  buttons: ButtonsSpec | null;
  neckFinish: NeckFinish;
  neckDepthMm: number;
  armholeBinding: boolean;
  hood: HoodSpec | null;
  collar: CollarSpec | null;
  pockets: PocketSpec[];
  sleeves: SleeveSpec;
  hemband: BandSpec | null;
  waist: WaistSpec | null;
  ankleCuffs: BandSpec | null;
  sidePanels: { widthMm: number } | null;
  straps: StrapSpec[];
  hat: HatSpec | null;
  contours: Partial<Record<ContourRole, DiagramContour>>;
  parts: PatternDiagramSpec[]; // a set (tracksuit): one spec per garment, drawn as one outfit; empty otherwise
  unmappedPieces: string[]; // piece ids no rule knows — validate.ts flags them so a new piece is never silently dropped
}

/** Named seam / edge polylines of one view (same frame as the primitives) — step diagrams highlight them. */
export type FlatMarks = Record<string, Point[][]>;

export interface GarmentView {
  view: ViewSide;
  prims: Prim[]; // centred on x = 0, mm at the real middle size
  marks: FlatMarks;
  features: string[]; // sorted tags of what was drawn ('hood', 'zip', 'pocket:kangaroo', ...)
}

export interface DiagramIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  view?: ViewSide;
}

export interface GarmentViews {
  front: GarmentView;
  back: GarmentView;
  issues: DiagramIssue[];
}
