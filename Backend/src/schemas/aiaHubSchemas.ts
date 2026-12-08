/**
 * Request validation for Aia's knowledge hub admin API (routes/admin/adminAiaHub.ts): tools, links and media entries.
 * Bodies are STRICT (an unknown key is a 400). Field limits and the address rule are enforced again in
 * services/knowledgeBase/hubEntries.ts, which is the source of truth.
 */
import { z } from 'zod';

export const hubCategorySchema = z.enum(['tools', 'links', 'media']);

export const hubEntryBodySchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    url: z.string().trim().min(1).max(500),
    description: z.string().trim().min(1).max(2000),
    topics: z.string().trim().max(400).optional(),
    mediaKind: z.enum(['video', 'image']).optional(),
    stage: z.enum(['VERIFIED', 'PENDING', 'TRASH']).optional(),
  })
  .strict();

export const hubEntryCreateSchema = hubEntryBodySchema.extend({ category: hubCategorySchema }).strict();

export const hubEntryStageSchema = z.object({ stage: z.enum(['VERIFIED', 'PENDING', 'TRASH']) }).strict();

export const hubEntryMoveSchema = z.object({ category: hubCategorySchema }).strict();

/** Entry ids are the document names "aia-hub/<category>/<slug>"; anything else is not a hub entry. */
export const hubEntryIdSchema = z.string().regex(/^aia-hub\/(tools|links|media)\/[a-z0-9-]{1,80}$/);
