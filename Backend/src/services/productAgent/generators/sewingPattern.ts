/**
 * Product agent — sewing pattern generator (category SEWING_PATTERN).
 * Exports: generateSewingPattern, patternBriefSchema.
 *
 * Without a photo: one small JSON text call turns the chosen theme ("kids' zip-up hoodie, sizes 1–8 years") into a pattern
 * spec; everything else (grading, SVG, A4 tiling, plotter PDF, cover sheet, mockups, listing) is computed locally by
 * services/sewingPattern, so a run costs a few cents. The admin's photo-based flow lives in routes/admin/adminPatternStudio.ts.
 */
import { z } from 'zod';
import { writeJson } from '../ai';
import { buildPatternKit, kitToDraft } from '../../sewingPattern/kit';
import { makeSpec } from '../../sewingPattern/spec';
import { GARMENT_TYPES } from '../../sewingPattern/types';
import { themeNotes } from '../themes';
import type { Generator } from './shared';

export const patternBriefSchema = z.object({
  garment: z.enum(GARMENT_TYPES),
  sizeRange: z.enum(['kids-0-11', 'adult-xs-3xl']),
  title: z.string().trim().min(3).max(120),
  styleNotes: z.string().trim().max(300).default(''),
});

export const generateSewingPattern: Generator = async (ctx) => {
  const brief = await writeJson(
    ctx.cost,
    `You plan one printable sewing pattern for CDC Studio's shop. Pick "garment" from exactly: ${GARMENT_TYPES.join(', ')}; "sizeRange" is "kids-0-11" (ages 0–11 years) or "adult-xs-3xl" (XS–3XL).
"title" is a short English product name; "styleNotes" one sentence on fit and details. Return JSON {"garment","sizeRange","title","styleNotes"}.`,
    `Theme: ${ctx.theme.theme}\n${themeNotes(ctx.theme)}`,
    patternBriefSchema,
    { tier: 'mini', label: 'product-agent:sewing-pattern' }
  );
  const kit = await buildPatternKit(makeSpec({ ...brief, brand: 'CDC Studio' }));
  return kitToDraft(kit);
};
