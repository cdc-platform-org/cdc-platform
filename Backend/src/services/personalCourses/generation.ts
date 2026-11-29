/**
 * Personal courses - the two AI jobs that build a course: the syllabus ("outline") and the content of one lesson.
 * Exports: buildOutline, buildLessonContent, clampOutline, refundUsage.
 *
 * Both run through courseMentorAgent/mentorModels.jsonWithModel on the main model (Georgian a person reads comes from the capable
 * tier), so every call is written to the mentor token ledger (MentorAiUsage, kind TASK) with real provider token counts.
 * Before each call consumeUsage() checks the learner's DAILY caps (small on the trial) and the MONTHLY budget (35 GEL):
 * exceeding either is a 429 and no model is called. If the model then fails, the daily unit is given back.
 * The model only DRAFTS: its JSON is validated by types.ts schemas and clamped here; ids, order, priorities and access are code.
 */
import { prisma } from '../../lib/prisma';
import { jsonWithModel } from '../courseMentorAgent/mentorModels';
import { consumeUsage, utcDay } from '../courseMentorAgent/usageLimits';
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

/** Gives a daily unit back when the model produced nothing (the learner got no course / lesson / answer for it). Best effort. */
export async function refundUsage(userId: string, kind: 'aiCalls' | 'messages'): Promise<void> {
  try {
    await prisma.mentorUsageDay.updateMany({ where: { studentId: userId, day: utcDay(), [kind]: { gt: 0 } }, data: { [kind]: { decrement: 1 } } });
  } catch (err) {
    console.error('[personalCourses/generation] could not refund the daily unit:', err instanceof Error ? err.message : err);
  }
}

export async function buildOutline(userId: string, brief: CourseBrief): Promise<{ outline: Outline; passages: KnowledgePassage[] }> {
  const passages = await findPassagesForGoal(brief.goal);
  await consumeUsage(userId, 'aiCalls');
  try {
    const budget = Math.min(LIMITS.maxLessons, lessonBudget(brief.daysLeft));
    const raw = await jsonWithModel('main', outlinePrompt(brief, passages, budget), outlineSchema, 3500, { userId, kind: 'TASK' });
    return { outline: clampOutline(raw, budget), passages };
  } catch (err) {
    await refundUsage(userId, 'aiCalls');
    throw err;
  }
}

export async function buildLessonContent(userId: string, brief: LessonBrief): Promise<{ content: LessonContent; passages: KnowledgePassage[] }> {
  // Material for THIS lesson first; if the base has none on its title, fall back to the course goal.
  let passages = await findPassagesForGoal(`${brief.lessonTitle} ${brief.goal}`);
  if (passages.length === 0) passages = await findPassagesForGoal(brief.goal);
  await consumeUsage(userId, 'aiCalls');
  try {
    const content = await jsonWithModel('main', lessonPrompt(brief, passages), lessonContentSchema, 4500, { userId, kind: 'TASK' });
    return { content, passages };
  } catch (err) {
    await refundUsage(userId, 'aiCalls');
    throw err;
  }
}
