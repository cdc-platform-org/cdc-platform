/**
 * Book Studio — outline, content-block manuscript and QA finding schemas (plan §4 Stage 1–2, §9A.4).
 * Exports: outlineSchema/Outline, blockSchema/Block, chapterDocSchema/ChapterDoc, findingSchema/Finding, blocksToText(), countWords().
 *
 * The model's output is untrusted: every model response is parsed with these schemas before it is stored, and a response that
 * does not parse is a failed (billed) attempt, never a half-saved chapter. A content-block document (not Markdown) is what the
 * typesetter consumes, so structure can be linted.
 */
import { z } from 'zod';

const t = (max: number) => z.string().trim().min(1).max(max);

export const outlineSchema = z.object({
  title: t(160),
  subtitle: z.string().trim().max(200).optional(),
  chapters: z.array(z.object({
    number: z.number().int().min(1).max(60),
    title: t(160),
    summary: t(800),
    beats: z.array(t(300)).min(2).max(12),
    targetWords: z.number().int().min(200).max(6000),
    // non-fiction chapter contract (plan §4 Stage 2): hook → examples → framework → exercise → recap
    hasExercise: z.boolean().default(true),
  })).min(3).max(40),
}).superRefine((o, ctx) => {
  o.chapters.forEach((c, i) => {
    if (c.number !== i + 1) ctx.addIssue({ code: 'custom', path: ['chapters', i, 'number'], message: 'chapter numbers must be 1..N in order' });
  });
});
export type Outline = z.infer<typeof outlineSchema>;

export const blockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('heading'), level: z.number().int().min(1).max(3), text: t(200) }),
  z.object({ type: z.literal('para'), text: t(4000) }),
  z.object({ type: z.literal('list'), ordered: z.boolean().default(false), items: z.array(t(600)).min(1).max(20) }),
  z.object({ type: z.literal('callout'), kind: t(40), title: z.string().trim().max(120).optional(), text: t(2000) }),
  z.object({ type: z.literal('exercise'), title: t(120), steps: z.array(t(600)).min(1).max(12) }),
  z.object({ type: z.literal('quote'), text: t(1000), attribution: z.string().trim().max(120).optional() }),
  z.object({ type: z.literal('scene_break') }),
]);
export type Block = z.infer<typeof blockSchema>;

export const chapterDocSchema = z.object({ blocks: z.array(blockSchema).min(3).max(200) });
export type ChapterDoc = z.infer<typeof chapterDocSchema>;

/** One linguistic-editor finding about a sentence/span of a chapter (plan §9A.4). */
export const findingSchema = z.object({
  // Block number the editor saw (`[n]` in its prompt); preferred over text search so a repeated word maps to the right block.
  index: z.number().int().min(0).max(500).optional(),
  span: t(600),
  category: z.enum(['grammar', 'case', 'conjugation', 'syntax', 'calque', 'register', 'spelling', 'filler']),
  severity: z.enum(['error', 'warning']),
  suggestion: z.string().trim().max(600).default(''),
});
export type Finding = z.infer<typeof findingSchema>;
export const findingsDocSchema = z.object({ findings: z.array(findingSchema).max(40) });

/** Plain text of a chapter in reading order (used by QA metrics, the memory step and the next chapter's context). */
export function blocksToText(blocks: Block[]): string {
  return blocks.map((b) => {
    switch (b.type) {
      case 'heading': case 'para': case 'quote': return b.text;
      case 'list': return b.items.join('\n');
      case 'callout': return [b.title, b.text].filter(Boolean).join('\n');
      case 'exercise': return [b.title, ...b.steps].join('\n');
      case 'scene_break': return '';
    }
  }).filter(Boolean).join('\n\n');
}

export function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? []).length;
}
