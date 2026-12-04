/**
 * Zod schemas for editing a finished children's book (PUT /api/childrens-books/:id/content).
 * Page text itself is validated by bookStoryTextService.validateStoryTextEdits (shared with the
 * pre-payment editor), so it is only shape-checked here.
 */
import { z } from 'zod';

// Single-line text: no control characters or line breaks (the title also
// goes into a download file name).
const oneLine = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'Invalid characters.');

export const BOOK_TITLE_MAX = 120;
export const BOOK_DEDICATION_MAX = 300;
export const BOOK_BLURB_MAX = 800;

export const finishedBookContentSchema = z
  .object({
    title: oneLine(BOOK_TITLE_MAX).optional(),
    // Empty string / null removes the dedication.
    dedication: z.string().trim().max(BOOK_DEDICATION_MAX).nullable().optional(),
    // The short introduction on the title page and back cover.
    blurb: z.string().trim().min(1).max(BOOK_BLURB_MAX).optional(),
    pages: z.array(z.object({ pageNumber: z.number().int(), storyText: z.string() })).min(1).max(20).optional(),
  })
  .strict()
  .refine((v) => v.title !== undefined || v.dedication !== undefined || v.blurb !== undefined || v.pages !== undefined, 'Nothing to save.');

export type FinishedBookContentInput = z.infer<typeof finishedBookContentSchema>;
