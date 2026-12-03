/**
 * Personal courses - the two AI jobs that build a course: the syllabus ("outline") and the content of one lesson.
 * Exports: buildOutline, buildLessonContent, clampOutline.
 *
 * Both run through courseMentorAgent/mentorModels.jsonWithModel on the main model (Georgian a person reads comes from the capable
 * tier), so every call is written to the mentor token ledger (MentorAiUsage, kind TASK) with real provider token counts, retries
 * included. withDailyUnit() checks the learner's DAILY caps (small on the trial) and the MONTHLY budget (35 GEL) before the model is
 * called - exceeding either is a 429 and nothing is spent - and gives the unit back if the call fails WITHOUT any tokens billed.
 * The model only DRAFTS: its JSON is validated by types.ts schemas and clamped here; ids, order, priorities and access are code.
 */
import { jsonWithModel } from '../courseMentorAgent/mentorModels';
import { withDailyUnit } from './dailyUnit';
import { KnowledgePassage, findPassagesForGoal } from './knowledge';
import { CourseBrief, LessonBrief, lessonPrompt, outlinePrompt } from './prompts';
import { lessonBudget } from './priority';
import { LIMITS, LessonContent, Outline, lessonContentSchema, outlineSchema } from './types';

/** Keeps the syllabus inside LIMITS.maxLessons whatever the model returned; modules left without lessons are dropped. */
export function clampOutline(outline: Outline, maxLessons: number = LIMITS.maxLessons): Outline {
  let left = maxLessons;
  const modules = outline.modules
    .map((m) => {
      const lessons = m.lessons.slice(0, Math.max(0, left));
      left -= lessons.length;
      return { ...m, lessons };
    })
    .filter((m) => m.lessons.length > 0);
  return { ...outline, modules };
}

export async function buildOutline(userId: string, brief: CourseBrief): Promise<{ outline: Outline; passages: KnowledgePassage[] }> {
  const budget = Math.min(LIMITS.maxLessons, lessonBudget(brief.daysLeft));
  // The knowledge lookup (it may call the embeddings service) runs INSIDE the gated unit: a learner over the daily cap or the monthly budget
  // is refused before anything is spent. Embedding lookups are not in the token ledger (negligible, same as the Aia stage demo).
  const { raw, passages } = await withDailyUnit(userId, 'aiCalls', async () => {
    const found = await findPassagesForGoal(brief.goal);
    return { raw: await jsonWithModel('main', outlinePrompt(brief, found, budget), outlineSchema, 3500, { userId, kind: 'TASK' }), passages: found };
  });
  return { outline: clampOutline(raw, budget), passages };
}

export async function buildLessonContent(userId: string, brief: LessonBrief): Promise<{ content: LessonContent; passages: KnowledgePassage[] }> {
  // Material for THIS lesson and for the course goal: each is searched on its own, the best excerpts win.
  const { content, passages } = await withDailyUnit(userId, 'aiCalls', async () => {
    const found = await findPassagesForGoal(brief.lessonTitle, brief.goal);
    return { content: await jsonWithModel('main', lessonPrompt(brief, found), lessonContentSchema, 4500, { userId, kind: 'TASK' }), passages: found };
  });
  return { content, passages };
}
