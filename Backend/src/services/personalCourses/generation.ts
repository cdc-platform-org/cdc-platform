/**
 * Personal courses - the two AI jobs that build a course: the syllabus ("outline") and the content of one lesson.
 * Exports: buildOutline, buildModule, buildLessonContent, clampOutline.
 *
 * Both run through courseMentorAgent/mentorModels.jsonWithModel on the main model (Georgian a person reads comes from the capable
 * tier), so every call is written to the mentor token ledger (MentorAiUsage, kind TASK) with real provider token counts, retries
 * included. withDailyUnit() checks the learner's DAILY caps (small on the trial) and the MONTHLY budget (35 GEL) before the model is
 * called - exceeding either is a 429 and nothing is spent - and gives the unit back if the call fails WITHOUT any tokens billed.
 * The model only DRAFTS: its JSON is validated by types.ts schemas and clamped here; ids, order, priorities and access are code.
 * With AIA_REQUIRE_KNOWLEDGE=true (off by default) a goal the knowledge base has no material on is refused before the model is called.
 */
import { knowledgeGapMessage, requireKnowledge } from '../aiaKnowledge';
import { jsonWithModel } from '../courseMentorAgent/mentorModels';
import { withDailyUnit } from './dailyUnit';
import { KnowledgePassage, findPassagesForGoal, recordGoalGap, searchPassagesForGoal } from './knowledge';
import { CourseBrief, ExistingCourse, LessonBrief, lessonPrompt, modulePrompt, outlinePrompt } from './prompts';
import { lessonBudget } from './priority';
import { LIMITS, LessonContent, NewModule, Outline, PersonalCourseError, lessonContentSchema, newModuleSchema, outlineSchema } from './types';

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
    const { passages: found, failed } = await searchPassagesForGoal(brief.goal);
    if (found.length === 0 && !failed && requireKnowledge()) {
      // Strict mode (AIA_REQUIRE_KNOWLEDGE=true, off by default): no validated material, no course. Nothing was billed, so withDailyUnit gives the
      // unit back; the topic goes to the admins' "resources to add" list as a real refusal. The text is the fixed sentence of the Aia voice demo,
      // which says the topic "was passed to the team": so, like the voice demo, the learner is only refused when that is true (the gap was stored)
      // and when the lookup worked (an outage of the knowledge search is not a gap: the course is built as in the default mode).
      if (await recordGoalGap(brief.goal, brief.language, [], true)) throw new PersonalCourseError(422, knowledgeGapMessage(brief.language), 'KNOWLEDGE_GAP');
    }
    return { raw: await jsonWithModel('main', outlinePrompt(brief, found, budget), outlineSchema, 3500, { userId, kind: 'TASK' }), passages: found };
  });
  return { outline: clampOutline(raw, budget), passages };
}

/** One AI call that writes ONE new module for an existing course (daily caps + monthly budget are checked first, like the syllabus). */
export async function buildModule(userId: string, brief: CourseBrief, course: ExistingCourse, topic: string): Promise<{ module: NewModule; passages: KnowledgePassage[] }> {
  const { raw, passages } = await withDailyUnit(userId, 'aiCalls', async () => {
    const { passages: found } = await searchPassagesForGoal(`${topic} ${brief.goal}`.slice(0, 300));
    return { raw: await jsonWithModel('main', modulePrompt(brief, course, topic, found, LIMITS.maxLessonsPerAddedModule), newModuleSchema, 2500, { userId, kind: 'TASK' }), passages: found };
  });
  return { module: raw, passages };
}

export async function buildLessonContent(userId: string, brief: LessonBrief): Promise<{ content: LessonContent; passages: KnowledgePassage[] }> {
  // Material for THIS lesson and for the course goal: each is searched on its own, the best excerpts win.
  const { content, passages } = await withDailyUnit(userId, 'aiCalls', async () => {
    const found = await findPassagesForGoal(brief.lessonTitle, brief.goal);
    return { content: await jsonWithModel('main', lessonPrompt(brief, found), lessonContentSchema, 7500, { userId, kind: 'TASK' }), passages: found };
  });
  return { content, passages };
}
