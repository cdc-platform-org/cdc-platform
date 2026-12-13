/**
 * Studio pipeline — what a plan will cost before it runs: images to
 * generate, minutes (the image tier is paced to ~3 requests/min) and USD.
 * Exports: PlanEstimate, estimatePlan.
 *
 * Coloring books use the page-based estimate in productAgent/formats/coloring.ts;
 * other categories use the per-product numbers in productAgent/categories.ts
 * and a typical image count per product (QA regenerations included).
 */
import { AZURE_IMAGE_RPM } from '../../utils/env';
import { AGENT_CATEGORIES, AgentCategoryKey } from '../productAgent/categories';
import { coloringBookEstimate } from '../productAgent/formats/coloring';
import type { PipelinePlan } from './plan';

export interface PlanEstimate {
  images: number;
  minutes: number;
  usd: number;
}

// Images per product incl. ~20% QA regenerations.
const IMAGES_PER_PRODUCT: Record<AgentCategoryKey, number> = {
  PRINTS: 4,
  KIDS_WORKSHEETS: 2,
  PLANNERS: 0,
  CV_TEMPLATES: 0,
  BUSINESS_TEMPLATES: 1,
  INVITATIONS: 1,
  EXAM_PREP: 0,
  VECTOR_LOGOS: 0,
  TSHIRT_PNG: 2,
  MUG_WRAP: 2,
  TOTE_PNG: 2,
  STICKER_SHEET: 13,
  COLORING_BOOK: 0, // page-based, see below
  SEWING_PATTERN: 0, // vector output, built locally
};

export function estimatePlan(plan: Pick<PipelinePlan, 'count' | 'category' | 'pageCount'>, imageRpm = AZURE_IMAGE_RPM): PlanEstimate {
  if (plan.category === 'COLORING_BOOK') {
    const one = coloringBookEstimate(plan.pageCount ?? 30, imageRpm);
    return { images: one.images * plan.count, minutes: one.minutes * plan.count, usd: Math.round(one.usd * plan.count * 100) / 100 };
  }
  const images = IMAGES_PER_PRODUCT[plan.category] * plan.count;
  const workingRpm = Math.max(1, Math.floor(imageRpm * 0.85));
  // Text-only products still take ~1 minute each (brief + PDF rendering).
  const minutes = Math.max(plan.count, Math.ceil(Math.max(images / workingRpm, (images * 40) / 60)));
  return { images, minutes, usd: Math.round(AGENT_CATEGORIES[plan.category].estimatedCostUsd * plan.count * 100) / 100 };
}
