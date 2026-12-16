/**
 * The shape and length rules of a full lesson: at least 35 minutes counting the voiced video, the questions and the practice,
 * built from blocks of explain -> examples -> "remember" -> one question. Decided here, in code: the model drafts the text,
 * this file says whether the lesson is long enough and shaped right. The slide/plan types live in videoTutorials/plan.ts, the
 * drafting in videoTutorials/lessonInteractive.ts.
 */
import type { TutorialLanguage, TutorialPlan } from '../videoTutorials/plan';

export const MIN_LESSON_MINUTES = 35;
export const MAX_QUESTIONS = 6;
export const MIN_EXAMPLES = 3;
/** One question with its feedback and the learner's thinking time. */
export const MINUTES_PER_QUESTION = 1.5;

// Characters spoken per minute at the platform's narration pace. Georgian is measured (442 characters took 37.2 s at speed 0.96,
// 2026-12-16, Eka voice); the others are estimates until each voice is timed the same way.
const CHARS_PER_MINUTE: Record<TutorialLanguage, number> = {
  ka: 713, en: 900, de: 900, es: 900, fr: 900, uk: 800, tr: 800, hy: 750, az: 800,
};

export const charsPerMinute = (language: TutorialLanguage): number => CHARS_PER_MINUTE[language];

export const spokenMinutes = (chars: number, language: TutorialLanguage): number => Math.max(0, chars) / CHARS_PER_MINUTE[language];

export type ShapeIssueCode = 'TOO_SHORT' | 'TOO_MANY_QUESTIONS' | 'QUESTION_NOT_AFTER_RECAP' | 'TOO_FEW_EXAMPLES' | 'NO_RECAP';
export interface ShapeIssue { code: ShapeIssueCode; message: string }

/** Whole-lesson minutes: voice-over + questions + the practice the learner does in the editor. */
export function lessonMinutes(plan: TutorialPlan, practiceMinutes: number, language: TutorialLanguage): number {
  const chars = plan.slides.reduce((sum, s) => sum + s.narration.length, 0);
  return spokenMinutes(chars, language) + plan.checkpoints.length * MINUTES_PER_QUESTION + Math.max(0, practiceMinutes);
}

export function checkLessonShape(plan: TutorialPlan, practiceMinutes: number, language: TutorialLanguage): ShapeIssue[] {
  const issues: ShapeIssue[] = [];
  const minutes = lessonMinutes(plan, practiceMinutes, language);
  if (minutes < MIN_LESSON_MINUTES) {
    issues.push({ code: 'TOO_SHORT', message: `The lesson is about ${minutes.toFixed(1)} minutes; ${(MIN_LESSON_MINUTES - minutes).toFixed(1)} more are needed.` });
  }
  if (plan.checkpoints.length > MAX_QUESTIONS) issues.push({ code: 'TOO_MANY_QUESTIONS', message: `At most ${MAX_QUESTIONS} questions per lesson.` });
  if (plan.checkpoints.some((c) => plan.slides[c.afterSlide]?.role !== 'remember')) {
    issues.push({ code: 'QUESTION_NOT_AFTER_RECAP', message: 'Every question must come right after a "remember" slide.' });
  }
  if (plan.slides.filter((s) => s.role === 'example').length < MIN_EXAMPLES) issues.push({ code: 'TOO_FEW_EXAMPLES', message: `At least ${MIN_EXAMPLES} example slides are needed.` });
  if (!plan.slides.some((s) => s.role === 'remember')) issues.push({ code: 'NO_RECAP', message: 'The lesson needs at least one "remember" slide.' });
  return issues;
}
