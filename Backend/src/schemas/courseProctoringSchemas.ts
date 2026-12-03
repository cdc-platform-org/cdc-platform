/**
 * Zod schemas for the Focus Guard endpoints (routes/courseProctoring.ts). LIMIT_REACHED is deliberately not accepted
 * from a browser: only the server decides that the limit was reached.
 */
import { z } from 'zod';

export const CLIENT_PROCTORING_EVENTS = [
  'RULES_ACCEPTED',
  'TAB_HIDDEN',
  'WINDOW_BLUR',
  'SCREENSHOT_KEY',
  'COPY_ATTEMPT',
  'PASTE_ATTEMPT',
  'CUT_ATTEMPT',
  'CONTEXT_MENU',
] as const;

const idField = z.string().trim().min(1).max(64);

export const proctoringEventSchema = z
  .object({
    courseId: idField,
    context: z.enum(['LESSON', 'EXAM']).default('LESSON'),
    lessonId: idField.nullish(),
    eventType: z.enum(CLIENT_PROCTORING_EVENTS),
  })
  .refine((v) => v.context === 'EXAM' || v.eventType === 'RULES_ACCEPTED' || !!v.lessonId, {
    message: 'lessonId is required for a lesson event.',
    path: ['lessonId'],
  });

export const proctoringPolicyQuerySchema = z.object({
  courseId: idField,
  context: z.enum(['LESSON', 'EXAM']).default('LESSON'),
  lessonId: idField.optional(),
});
