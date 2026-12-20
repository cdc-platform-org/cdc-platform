/**
 * Sewing pattern studio — shared types.
 * Exports: GarmentType, GARMENT_TYPES, Point, Measurements, SizeDef, SizeRange, PieceDef, PatternSpec, GradedPiece, GradedPattern.
 *
 * Units: millimetres everywhere, y grows DOWN (like SVG). Each piece is drawn around its own origin so that every
 * size of one piece nests in the same coordinate system (the usual graded-pattern overlay).
 */
import type { Attribution } from './attribution';

export const GARMENT_TYPES = ['tshirt', 'dress', 'skirt', 'hoodie', 'tote', 'vest', 'trousers', 'shorts', 'apron', 'jacket', 'shirt', 'hat', 'scarf', 'sweatshirt', 'joggers', 'tracksuit'] as const;
export type GarmentType = (typeof GARMENT_TYPES)[number];

export interface Point {
  x: number;
  y: number;
}

// Body measurements in cm (garment ease is added by the blocks).
export interface Measurements {
  height: number;
  chest: number;
  waist: number;
  hip: number;
  shoulder: number; // shoulder seam length, neck point to shoulder tip
  neck: number; // neck circumference
  armLength: number; // shoulder tip to wrist
  backLength: number; // nape to natural waist
  crotchDepth: number; // waist to seat, sitting
  skirtLength: number; // waist to knee-ish (adult) / proportional (kids)
}

export interface SizeDef {
  label: string; // "4Y", "M"
  group: 'kids' | 'adult';
  sex?: 'women' | 'men';
  m: Measurements;
}

// 'adult-xs-3xl' is the Women's range (kept under its original key so saved specs still load).
export type SizeRange = 'kids-0-11' | 'adult-xs-3xl' | 'men-s-3xl';

export type EdgeKind = 'seam' | 'hem' | 'fold' | 'none';

// One run of an outline: the points walked in order and what happens along it.
export interface OutlineEdge {
  pts: Point[]; // consecutive points; the last point of an edge is the first of the next
  kind: EdgeKind;
}

export interface PieceDef {
  id: string;
  nameEn: string;
  nameKa: string;
  // Closed outline as consecutive edges (walked clockwise on screen).
  edges: OutlineEdge[];
  // Grainline arrow endpoints.
  grain: { a: Point; b: Point };
  notches: Point[];
  // Fabric cut count; `onFold` pieces are cut once on a fold (a mirrored pair).
  cut: { count: number; onFold: boolean; mirror?: boolean; fabric?: 'main' | 'rib' | 'interfacing' | 'lining' };
}

export interface PatternSpec {
  garment: GarmentType;
  range: SizeRange;
  sizes: string[]; // labels, smallest first
  brand: string;
  title: string;
  styleNotes: string;
  seamAllowanceMm: number;
  hemAllowanceMm: number;
  // Brand / creator / studio credit printed on every PDF (optional so specs saved before it still load).
  attribution?: Attribution;
}

export interface GradedPiece {
  id: string;
  nameEn: string;
  nameKa: string;
  // Per size label: the sewing line (no allowance) and the cutting line (with allowance), closed polygons.
  stitch: Record<string, Point[]>;
  cutLine: Record<string, Point[]>;
  // The fold edge of the middle size (start, end), when the piece is cut on a fold.
  fold?: { a: Point; b: Point };
  grain: { a: Point; b: Point };
  notches: Record<string, Point[]>;
  cut: PieceDef['cut'];
}

export interface GradedPattern {
  spec: PatternSpec;
  pieces: GradedPiece[];
}
