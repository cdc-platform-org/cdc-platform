/**
 * Sewing pattern studio — turns a spec into a graded pattern (every piece in every size, sewing + cutting lines).
 * Exports: makeSpec, gradePattern, SpecInput, GARMENT_LABELS.
 *
 * Grading = building each size's block from its own measurements (not scaling one block), so sleeve cap, neck and
 * armhole change shape between sizes the way a commercial graded pattern does. All sizes share the piece origin.
 */
import { resolveAttribution, type Attribution } from './attribution';
import { buildPieces } from './garments';
import { flatten, offsetPolygon } from './geometry';
import { parseSizeRange, RANGE_INFO, sizesFor } from './sizes';
import { GARMENT_TYPES } from './types';
import type { GarmentType, GradedPattern, GradedPiece, PatternSpec, Point, SizeRange } from './types';

export interface SpecInput {
  garment?: string;
  sizeRange?: string; // "kids-0-11" | "adult-xs-3xl" (women) | "men-s-3xl", or free text such as "kids", "women", "men"
  sizes?: string[]; // subset of labels
  brand?: string;
  title?: string;
  styleNotes?: string;
  seamAllowanceMm?: number;
  hemAllowanceMm?: number;
  attribution?: Partial<Attribution> | null;
}

export const GARMENT_LABELS: Record<GarmentType, { en: string; ka: string }> = {
  tshirt: { en: 'T-shirt', ka: 'მაისური' },
  dress: { en: 'Dress', ka: 'კაბა' },
  skirt: { en: 'Skirt', ka: 'ქვედაბოლო' },
  hoodie: { en: 'Zip-up hoodie', ka: 'ჰუდი ელვით' },
  tote: { en: 'Tote bag', ka: 'ჩანთა' },
  vest: { en: 'Vest', ka: 'ჟილეტი' },
  trousers: { en: 'Trousers', ka: 'შარვალი' },
  shorts: { en: 'Shorts', ka: 'შორტი' },
  apron: { en: 'Apron', ka: 'წინსაფარი' },
  jacket: { en: 'Jacket', ka: 'ქურთუკი' },
  shirt: { en: 'Shirt', ka: 'პერანგი' },
  hat: { en: 'Bucket hat', ka: 'ქუდი' },
  scarf: { en: 'Scarf', ka: 'შარფი' },
  sweatshirt: { en: 'Sweatshirt', ka: 'სვიტშერტი' },
  joggers: { en: 'Joggers', ka: 'ჯოგერი' },
  tracksuit: { en: 'Tracksuit / sweatsuit set', ka: 'სპორტული ორეული' },
};

const clamp = (n: number | undefined, lo: number, hi: number, d: number) => (Number.isFinite(n) ? Math.min(hi, Math.max(lo, n as number)) : d);

export function isGarment(v: unknown): v is GarmentType {
  return typeof v === 'string' && (GARMENT_TYPES as readonly string[]).includes(v);
}

export function makeSpec(input: SpecInput): PatternSpec {
  const garment: GarmentType = isGarment(input.garment) ? input.garment : 'tshirt';
  const range: SizeRange = parseSizeRange(input.sizeRange) ?? 'kids-0-11';
  const sizes = sizesFor(range, input.sizes).map((s) => s.label);
  const brand = (input.brand ?? '').trim().slice(0, 40) || 'CDC Studio';
  const label = GARMENT_LABELS[garment].en;
  const rangeText = RANGE_INFO[range].span;
  return {
    garment,
    range,
    sizes,
    brand,
    title: (input.title ?? '').trim().slice(0, 120) || `${label} sewing pattern, ${rangeText}`,
    styleNotes: (input.styleNotes ?? '').trim().slice(0, 500),
    seamAllowanceMm: clamp(input.seamAllowanceMm, 5, 20, 10),
    hemAllowanceMm: clamp(input.hemAllowanceMm, 10, 40, 20),
    attribution: resolveAttribution(input.attribution),
  };
}

export function gradePattern(spec: PatternSpec): GradedPattern {
  const defs = sizesFor(spec.range, spec.sizes);
  const mid = defs[Math.floor((defs.length - 1) / 2)];
  const byId = new Map<string, GradedPiece>();
  for (const size of defs) {
    for (const piece of buildPieces(spec.garment, size)) {
      const { pts, kinds } = flatten(piece.edges);
      const dist = kinds.map((k) => (k === 'seam' ? spec.seamAllowanceMm : k === 'hem' ? spec.hemAllowanceMm : 0));
      let g = byId.get(piece.id);
      if (!g) {
        g = { id: piece.id, nameEn: piece.nameEn, nameKa: piece.nameKa, stitch: {}, cutLine: {}, grain: piece.grain, notches: {}, cut: piece.cut };
        byId.set(piece.id, g);
      }
      g.stitch[size.label] = pts;
      g.cutLine[size.label] = offsetPolygon(pts, dist);
      g.notches[size.label] = piece.notches;
      if (size === mid) {
        g.grain = piece.grain;
        const fold = piece.edges.find((e) => e.kind === 'fold');
        if (fold) g.fold = { a: fold.pts[0] as Point, b: fold.pts[fold.pts.length - 1] as Point };
      }
    }
  }
  return { spec, pieces: [...byId.values()] };
}
