/**
 * A drafted lesson plan is saved the moment it exists, before the (slow) render starts, so a server restart or a failed render does not make the
 * text model write the lesson again. It lives under `Lesson.generatedContent.interactiveDrafts[language]`, a different key from the finished
 * videos (`interactive`): the learner page, the player and lessonInteractiveVideos() never read it, and a draft never replaces a finished video.
 * It is reused only when it still fits: the same language, the same drafting rules (lessonBlueprint.ts LESSON_RULES_VERSION), the same lesson
 * text and practice length it was written for, and it still passes the lesson standard. The database access lives in lessonInteractive.ts.
 */
import crypto from 'crypto';
import { LESSON_RULES_VERSION, checkLessonShape } from '../learning/lessonBlueprint';
import { TutorialLanguage, TutorialPlan, planSchema } from './plan';
import type { LessonFacts } from './lessonDraft';

export interface StoredDraft { plan: TutorialPlan; language: TutorialLanguage; rules: string; sourceHash: string; savedAt: string }

/** Identifies what the plan was written from: the lesson text the model saw, the language and the practice minutes. */
export const draftSourceHash = (facts: LessonFacts, language: TutorialLanguage, practiceMinutes: number): string =>
  crypto.createHash('sha256').update(JSON.stringify([facts, language, practiceMinutes])).digest('hex').slice(0, 32);

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const asContent = (content: unknown): Record<string, unknown> => (isRecord(content) ? content : {});

/** The draft to reuse for this exact source, or null (nothing stored, another language/rules/text, or it no longer passes the standard). */
export function reusableDraft(content: unknown, language: TutorialLanguage, sourceHash: string, practiceMinutes: number): TutorialPlan | null {
  const drafts = asContent(content).interactiveDrafts;
  const draft = isRecord(drafts) ? drafts[language] : null;
  if (!isRecord(draft) || draft.language !== language || draft.rules !== LESSON_RULES_VERSION || draft.sourceHash !== sourceHash) return null;
  const plan = planSchema.safeParse(draft.plan);
  if (!plan.success || checkLessonShape(plan.data, practiceMinutes, language).length > 0) return null;
  return plan.data;
}

export function withDraft(content: unknown, draft: Omit<StoredDraft, 'rules' | 'savedAt'>): Record<string, unknown> {
  const base = asContent(content);
  const drafts = isRecord(base.interactiveDrafts) ? base.interactiveDrafts : {};
  return { ...base, interactiveDrafts: { ...drafts, [draft.language]: { ...draft, rules: LESSON_RULES_VERSION, savedAt: new Date().toISOString() } } };
}

export function withoutDraft(content: unknown, language: TutorialLanguage): Record<string, unknown> {
  const base = asContent(content);
  if (!isRecord(base.interactiveDrafts) || !(language in base.interactiveDrafts)) return base;
  const { [language]: _gone, ...rest } = base.interactiveDrafts;
  const { interactiveDrafts: _all, ...others } = base;
  return Object.keys(rest).length ? { ...others, interactiveDrafts: rest } : others;
}
