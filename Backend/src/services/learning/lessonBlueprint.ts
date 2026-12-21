/**
 * The shape and length rules of a full lesson: about 35 minutes counting the voiced video, the questions and the practice, where the
 * VIDEO itself stays between 10 and 20 minutes, drafted to about 17 (the learner keeps time and energy for the practice), built from blocks of explain -> examples -> "remember" -> one question. Decided here, in code: the model drafts the text,
 * this file says whether the lesson is long enough and shaped right. The slide/plan types live in videoTutorials/plan.ts, the
 * drafting in videoTutorials/lessonInteractive.ts.
 */
import type { TutorialLanguage, TutorialPlan } from '../videoTutorials/plan';
import { splitCaptions } from '../videoTutorials/script';

export const MIN_LESSON_MINUTES = 35;
/** The video alone (speech + the breath after each caption): never longer than MAX, drafted to TARGET, never shorter than MIN while the lesson is under 35 min. */
export const MAX_VIDEO_MINUTES = 20;
export const TARGET_VIDEO_MINUTES = 17;
export const MIN_VIDEO_MINUTES = 10;
/**
 * How far under MIN_VIDEO_MINUTES a finished draft may land and still pass. videoMinutes() is an estimate from characters per minute (only
 * Georgian is measured), so an estimate a few seconds short (9.8 minutes) is inside its own error; refusing it threw away a whole drafted lesson (outline + 4-5
 * blocks of text-model calls) and blocked "re-voice the old videos". The drafter still aims at MIN (see isUnderVideoTarget).
 */
export const MIN_VIDEO_TOLERANCE_MINUTES = 0.5;
/** The breath per caption line in the length estimate; the render adds it after each spoken block (between captions spoken together Gemini pauses itself). */
export const CAPTION_GAP_SECONDS = 0.3;
export const MAX_QUESTIONS = 6;
export const MIN_EXAMPLES = 3;
/** Names the drafting rules a stored plan was written under: a plan from other rules is never reused (videoTutorials/lessonDraftStore.ts). */
export const LESSON_RULES_VERSION = `video${MIN_VIDEO_MINUTES}-${MAX_VIDEO_MINUTES}/lesson${MIN_LESSON_MINUTES}/q${MAX_QUESTIONS}/ex${MIN_EXAMPLES}`;
/** One question with its feedback and the learner's thinking time. */
export const MINUTES_PER_QUESTION = 1.5;

// Characters spoken per minute at the platform's narration pace. Georgian is measured (442 characters took 37.2 s at speed 0.96,
// 2026-12-16, Eka voice); the others are estimates until each voice is timed the same way.
const CHARS_PER_MINUTE: Record<TutorialLanguage, number> = {
  ka: 713, en: 900, de: 900, es: 900, fr: 900, uk: 800, tr: 800, hy: 750, az: 800,
};

export const charsPerMinute = (language: TutorialLanguage): number => CHARS_PER_MINUTE[language];

export const spokenMinutes = (chars: number, language: TutorialLanguage): number => Math.max(0, chars) / CHARS_PER_MINUTE[language];

export type ShapeIssueCode = 'TOO_SHORT' | 'TOO_LONG_VIDEO' | 'TOO_MANY_QUESTIONS' | 'QUESTION_NOT_AFTER_RECAP' | 'TOO_FEW_EXAMPLES' | 'NO_RECAP';
export interface ShapeIssue { code: ShapeIssueCode; message: string }

/** Length of the rendered video: the voice-over plus the breath after each caption line. */
export function videoMinutes(plan: TutorialPlan, language: TutorialLanguage): number {
  const chars = plan.slides.reduce((sum, s) => sum + s.narration.length, 0);
  const captions = plan.slides.reduce((sum, s) => sum + splitCaptions(s.narration).length, 0);
  return spokenMinutes(chars, language) + (captions * CAPTION_GAP_SECONDS) / 60;
}

/** True while the video is short of the strict minimum in a lesson under 35 minutes: the drafter adds a block then (no tolerance here). */
export function isUnderVideoTarget(plan: TutorialPlan, practiceMinutes: number, language: TutorialLanguage): boolean {
  return lessonMinutes(plan, practiceMinutes, language) < MIN_LESSON_MINUTES && videoMinutes(plan, language) < MIN_VIDEO_MINUTES;
}

/** Whole-lesson minutes: the video + questions + the practice the learner does in the editor. */
export function lessonMinutes(plan: TutorialPlan, practiceMinutes: number, language: TutorialLanguage): number {
  return videoMinutes(plan, language) + plan.checkpoints.length * MINUTES_PER_QUESTION + Math.max(0, practiceMinutes);
}

export function checkLessonShape(plan: TutorialPlan, practiceMinutes: number, language: TutorialLanguage): ShapeIssue[] {
  const issues: ShapeIssue[] = [];
  const minutes = lessonMinutes(plan, practiceMinutes, language);
  const video = videoMinutes(plan, language);
  // A lesson without a task has no practice to fill the 35 minutes, and the video is NOT stretched to make up for it: it only has to reach MIN.
  if (minutes < MIN_LESSON_MINUTES && video < MIN_VIDEO_MINUTES - MIN_VIDEO_TOLERANCE_MINUTES) {
    issues.push({ code: 'TOO_SHORT', message: `The video is about ${video.toFixed(1)} minutes; it needs at least ${MIN_VIDEO_MINUTES}.` });
  }
  if (video > MAX_VIDEO_MINUTES) {
    issues.push({ code: 'TOO_LONG_VIDEO', message: `The video is about ${video.toFixed(1)} minutes; it must stay under ${MAX_VIDEO_MINUTES}. Shorten the narration or split the topic into two lessons.` });
  }
  if (plan.checkpoints.length > MAX_QUESTIONS) issues.push({ code: 'TOO_MANY_QUESTIONS', message: `At most ${MAX_QUESTIONS} questions per lesson.` });
  if (plan.checkpoints.some((c) => plan.slides[c.afterSlide]?.role !== 'remember')) {
    issues.push({ code: 'QUESTION_NOT_AFTER_RECAP', message: 'Every question must come right after a "remember" slide.' });
  }
  if (plan.slides.filter((s) => s.role === 'example').length < MIN_EXAMPLES) issues.push({ code: 'TOO_FEW_EXAMPLES', message: `At least ${MIN_EXAMPLES} example slides are needed.` });
  if (!plan.slides.some((s) => s.role === 'remember')) issues.push({ code: 'NO_RECAP', message: 'The lesson needs at least one "remember" slide.' });
  return issues;
}
