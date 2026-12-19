/**
 * The shape of one tutorial video in one language: a list of slides (what is shown and spoken) and the quiz checkpoints that
 * the player asks at certain slides. The plan is what the admin edits, what the renderer turns into a 1920x1080 video and what
 * the public player receives together with the finished MP4 (checkpoints get a `timestampSec` once the slide timing is known).
 * Languages: the nine site locales (same list as Frontend/next-i18next.config.js). Drafting: draft.ts; rendering: render.ts.
 */
import { z } from 'zod';
import type { NarrationLanguage } from '../learning/lessonNarration';

export const TUTORIAL_LANGUAGES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;
export type TutorialLanguage = (typeof TUTORIAL_LANGUAGES)[number] & NarrationLanguage;

/** Name in English (used in AI prompts) and in the language itself (shown to the admin). */
export const LANGUAGE_NAMES: Record<TutorialLanguage, { english: string; native: string }> = {
  ka: { english: 'Georgian', native: 'ქართული' },
  en: { english: 'English', native: 'English' },
  de: { english: 'German', native: 'Deutsch' },
  es: { english: 'Spanish', native: 'Español' },
  fr: { english: 'French', native: 'Français' },
  uk: { english: 'Ukrainian', native: 'Українська' },
  tr: { english: 'Turkish', native: 'Türkçe' },
  hy: { english: 'Armenian', native: 'Հայերեն' },
  az: { english: 'Azerbaijani', native: 'Azərbaycanca' },
};

export const isTutorialLanguage = (v: unknown): v is TutorialLanguage => typeof v === 'string' && (TUTORIAL_LANGUAGES as readonly string[]).includes(v);

/** What a slide does in a full lesson (see learning/lessonBlueprint.ts); absent on tool walkthroughs. */
export const SLIDE_ROLES = ['explain', 'example', 'remember'] as const;
export const SLIDE_KINDS = ['title', 'bullets', 'steps', 'callout'] as const;
export const MAX_SLIDES = 24; // a full lesson is ~16 slides; the short tool walkthroughs stay well under this
export const MAX_CHECKPOINTS = 8;
/** Bullets one slide may carry. A model answer with more is joined down to this (fitText.ts fitBullets) rather than rejected. */
export const MAX_BULLETS = 4;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Character limits of the plan's texts; the lesson drafter fits model answers to them (fitText.ts) instead of failing a whole lesson. */
export const TEXT_LIMITS = { title: 120, bullet: 110, narration: 900, question: 220, option: 140, praise: 300, explanation: 400 } as const;

export const slideSchema = z.object({
  kind: z.enum(SLIDE_KINDS),
  role: z.enum(SLIDE_ROLES).optional(),
  title: text(TEXT_LIMITS.title),
  bullets: z.array(text(TEXT_LIMITS.bullet)).max(MAX_BULLETS).default([]),
  narration: text(TEXT_LIMITS.narration),
});

export const checkpointSchema = z
  .object({
    /** The question is asked right after this slide (0-based index) has finished. */
    afterSlide: z.number().int().min(0).max(MAX_SLIDES - 1),
    /** Filled in by the renderer / timing recalculation; clients never need to send it. */
    timestampSec: z.number().min(0).max(36_000).optional(),
    question: text(TEXT_LIMITS.question),
    options: z.array(text(TEXT_LIMITS.option)).min(2).max(4),
    correctIndex: z.number().int().min(0).max(3),
    praiseText: text(TEXT_LIMITS.praise),
    explanationText: text(TEXT_LIMITS.explanation),
  })
  .refine((c) => c.correctIndex < c.options.length, { message: 'correctIndex is outside the options', path: ['correctIndex'] });

export const planSchema = z
  .object({
    slides: z.array(slideSchema).min(1).max(MAX_SLIDES),
    checkpoints: z.array(checkpointSchema).max(MAX_CHECKPOINTS).default([]),
  })
  .refine((p) => p.checkpoints.every((c) => c.afterSlide < p.slides.length), { message: 'A checkpoint points past the last slide', path: ['checkpoints'] });

export type TutorialSlide = z.infer<typeof slideSchema>;
export type TutorialCheckpoint = z.infer<typeof checkpointSchema>;
export type TutorialPlan = z.infer<typeof planSchema>;

/** Start and end (seconds into the video) of every slide, measured by the renderer from the real voice-over length. */
export interface SlideTiming { start: number; end: number }

/**
 * Puts a `timestampSec` on every checkpoint: the moment its slide has finished speaking, sorted by time. Used after a render and
 * again when the admin edits only the questions of an already rendered video (no new render needed).
 */
export function withTimestamps(checkpoints: TutorialCheckpoint[], timings: SlideTiming[]): TutorialCheckpoint[] {
  if (!timings.length) return checkpoints;
  const last = timings.length - 1;
  return checkpoints
    .map((c) => ({ ...c, timestampSec: Math.round(timings[Math.min(c.afterSlide, last)].end * 100) / 100 }))
    .sort((a, b) => (a.timestampSec ?? 0) - (b.timestampSec ?? 0));
}

/** Every spoken line of a plan joined, for counting caption lines before a render is queued. */
export const planNarration = (plan: TutorialPlan) => plan.slides.map((s) => s.narration).join('\n\n');
