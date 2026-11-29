/**
 * Course knowledge (AI-led course, weekly refresh) — shared types and zod schemas.
 * Exports: KNOWLEDGE_KINDS, KnowledgeKind, rawItemSchema, rawBatchSchema, RawItem, StoredItem,
 * ValidationContext, ValidationResult, DiffSummary.
 */
import { z } from 'zod';

export const KNOWLEDGE_KINDS = ['CASE', 'TOOL', 'METHOD', 'PHRASE', 'MARKET'] as const;
export type KnowledgeKind = (typeof KNOWLEDGE_KINDS)[number];

// What the model must return for every item. `quote` is a short verbatim
// excerpt from the cited source; figures are only kept when it can be found there.
export const rawItemSchema = z.object({
  kind: z.enum(KNOWLEDGE_KINDS),
  stableKey: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z]+:[a-z0-9][a-z0-9-]*$/, 'stableKey must look like "tool:pitch-com"'),
  title: z.string().min(2).max(200),
  summary: z.string().min(10).max(1200),
  // PHRASE items: the English phrase and where to use it; others: free extra detail.
  details: z.string().max(2000).optional(),
  asOfDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  sourceUrl: z.string().url().optional(),
  quote: z.string().max(400).optional(),
});
export type RawItem = z.infer<typeof rawItemSchema>;

export const rawBatchSchema = z.object({ items: z.array(z.unknown()).max(80) });

export interface StoredItem {
  kind: KnowledgeKind;
  stableKey: string;
  payload: { title: string; summary: string; details?: string; quote?: string };
  asOfDate: Date | null;
  expiresAt: Date | null;
  sourceUrl: string | null;
  confidence: number;
  verified: boolean;
}

export interface ValidationContext {
  // Text actually fetched per source URL (normalised URL -> text).
  sourceTexts: Map<string, string>;
  now: Date;
  // Cases/market items older than this are dropped.
  maxAgeMonths: number;
  // When set, a refresh proposes only NEWS of this many recent days (CASE / MARKET items dated earlier are dropped from the proposal;
  // what the course already knows is carried forward by the merge). Null/absent = only the maxAgeMonths limit.
  newsWindowDays?: number | null;
}

export interface ValidationResult {
  items: StoredItem[];
  dropped: Array<{ stableKey: string; reason: string }>;
  total: number;
  validRatio: number;
}

export interface DiffSummary {
  added: string[];
  updated: string[];
  expired: string[];
  unchanged: number;
}
