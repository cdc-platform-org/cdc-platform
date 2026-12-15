/**
 * Sewing pattern studio — the garment registry: joins the basic blocks (blocks.ts) with the extended library (blocksMore.ts) and sportswear (blocksSport.ts).
 * Exports: buildPieces.
 */
import { CORE_BUILDERS } from './blocks';
import { MORE_BUILDERS } from './blocksMore';
import { SPORT_BUILDERS } from './blocksSport';
import type { GarmentType, PieceDef, SizeDef } from './types';

const BUILDERS = { ...CORE_BUILDERS, ...MORE_BUILDERS, ...SPORT_BUILDERS } as Record<GarmentType, (sz: SizeDef) => PieceDef[]>;

export function buildPieces(garment: GarmentType, size: SizeDef): PieceDef[] {
  return BUILDERS[garment](size);
}
