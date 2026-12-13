/**
 * Product agent — category → generator map.
 * Exports: GENERATORS.
 */
import { AgentCategoryKey } from '../categories';
import { Generator } from './shared';
import { generatePrints } from './prints';
import { generateWorksheets } from './worksheets';
import { generatePlanners } from './planners';
import { generateCvTemplates } from './cvTemplates';
import { generateBusinessTemplates } from './businessTemplates';
import { generateInvitations } from './invitations';
import { generateExamPrep } from './examPrep';
import { generateVectorLogos } from './vectorLogos';
import { generateMugWrap, generateTotePng, generateTshirtPng } from './pod';
import { generateStickerSheet } from './stickers';
import { generateColoringBook } from './coloringBook';
import { generateSewingPattern } from './sewingPattern';

export const GENERATORS: Record<AgentCategoryKey, Generator> = {
  PRINTS: generatePrints,
  KIDS_WORKSHEETS: generateWorksheets,
  PLANNERS: generatePlanners,
  CV_TEMPLATES: generateCvTemplates,
  BUSINESS_TEMPLATES: generateBusinessTemplates,
  INVITATIONS: generateInvitations,
  EXAM_PREP: generateExamPrep,
  VECTOR_LOGOS: generateVectorLogos,
  TSHIRT_PNG: generateTshirtPng,
  MUG_WRAP: generateMugWrap,
  TOTE_PNG: generateTotePng,
  STICKER_SHEET: generateStickerSheet,
  COLORING_BOOK: generateColoringBook,
  SEWING_PATTERN: generateSewingPattern,
};
