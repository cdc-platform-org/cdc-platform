/**
 * Personal courses - the personal AI mentor inside a lesson.
 * Exports: sendMentorMessage, compressIfNeeded.
 *
 * What the mentor knows each turn (mentorSystemPrompt): the learner's level from the screening, the course goal and deadline, THIS
 * lesson's material and practice task, the progress (finished lessons, recent self-check scores) and - to keep tokens bounded - a
 * running summary of the older chat plus a sliding window of the latest turns (contextWindow.ts). Chat runs on the cheap model;
 * a stuck learner (shouldEscalate) gets one gpt-4o turn when the plan's daily escalation allowance has room (the trial has none).
 * Every call is metered in the mentor token ledger (kind CHAT): consumeUsage() checks the daily caps and the monthly 35 GEL budget
 * first, and the unit is given back if the model fails. Chat and course text are data in the prompt (prompts.ts), never instructions.
 */
import { prisma } from '../../lib/prisma';
import { chatWithMain, chatWithMini, shouldEscalate } from '../courseMentorAgent/mentorModels';
import { mentorBudgetStatus } from '../courseMentorAgent/aiCostLedger';
import { consumeUsage, tryConsumeUsage } from '../courseMentorAgent/usageLimits';
import { AzureChatMessage } from '../ai/azureChatCompletionService';
import { MAX_MESSAGES_PER_LESSON, splitWindow, windowForPrompt } from './contextWindow';
import { refundUsage } from './generation';
import { assertLearnable, loadLesson } from './lessonService';
import { MentorContext, mentorSystemPrompt, summaryPrompt } from './prompts';
import { daysUntil } from './priority';
import { PersonalCourseError, lessonContentSchema } from './types';

const SUMMARY_MAX_CHARS = 1200;

type ChatRow = { role: string; content: string; createdAt: Date };

const toChat = (rows: ChatRow[]): AzureChatMessage[] => rows.map((m) => ({ role: m.role === 'USER' ? 'user' : 'assistant', content: m.content }));

/** Folds the turns that fell out of the window into the running summary. Best effort: a failure only means a longer prompt next time. */
export async function compressIfNeeded(userId: string, lessonId: string, language: string, messages: ChatRow[], summary: string | null, summaryUpTo: Date | null): Promise<boolean> {
  const { pending, shouldCompress } = splitWindow(messages, summaryUpTo);
  if (!shouldCompress) return false;
  try {
    // Housekeeping must never spend past the monthly cap; skipped when the budget is used up.
    if ((await mentorBudgetStatus(userId)).exhausted) return false;
    const next = await chatWithMini([{ role: 'user', content: summaryPrompt(summary, pending, language) }], 300, { userId, kind: 'CHAT' });
    await prisma.personalCourseLesson.update({ where: { id: lessonId }, data: { mentorSummary: next.trim().slice(0, SUMMARY_MAX_CHARS), mentorSummaryUpTo: pending[pending.length - 1].createdAt } });
    return true;
  } catch (err) {
    console.error('[personalCourses/mentor] could not compress the chat:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function sendMentorMessage(userId: string, lessonId: string, text: string, now = new Date()) {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson);
  const parsed = lesson.content ? lessonContentSchema.safeParse(lesson.content) : null;
  if (!parsed?.success) throw new PersonalCourseError(409, 'Open the lesson first.', 'LESSON_NOT_OPENED');
  const content = parsed.data;

  if ((await prisma.personalMentorMessage.count({ where: { lessonId } })) + 2 > MAX_MESSAGES_PER_LESSON) {
    throw new PersonalCourseError(409, 'The conversation of this lesson is full; continue in the next lesson.', 'CHAT_FULL');
  }
  // Daily caps + monthly budget; throws 429 (DAILY_LIMIT / NOT_IN_PLAN / MONTHLY_AI_BUDGET) before any model is called.
  await consumeUsage(userId, 'messages');

  try {
    const [history, progress] = await Promise.all([
      prisma.personalMentorMessage.findMany({ where: { lessonId }, orderBy: { createdAt: 'asc' }, select: { role: true, content: true, createdAt: true } }),
      prisma.personalCourseLesson.findMany({ where: { courseId: lesson.courseId }, select: { completedAt: true, quizScore: true } }),
    ]);
    const ctx: MentorContext = {
      courseTitle: lesson.course.title,
      goal: lesson.course.goal,
      experienceLevel: lesson.course.experienceLevel,
      daysLeft: daysUntil(lesson.course.deadlineAt, now),
      language: lesson.course.language,
      lessonTitle: lesson.title,
      objective: lesson.objective,
      explanation: content.explanation,
      practiceInstructions: content.practice.instructions,
      lessonNumber: lesson.orderIndex + 1,
      lessonCount: progress.length,
      completedLessons: progress.filter((p) => p.completedAt).length,
      recentScores: progress.filter((p) => p.completedAt && p.quizScore !== null).sort((a, b) => b.completedAt!.getTime() - a.completedAt!.getTime()).map((p) => p.quizScore as number),
      chatSummary: lesson.mentorSummary,
    };
    const turns = windowForPrompt(history, lesson.mentorSummaryUpTo);
    // A weak self-check result counts as "wrong answers" for the escalation rule; the trial's allowance is 0, so it stays on the cheap model.
    const escalate = shouldEscalate({ message: text, recentWrongAnswers: lesson.quizScore !== null && lesson.quizScore < 50 ? 2 : 0 }) && (await tryConsumeUsage(userId, 'escalations'));
    const messages: AzureChatMessage[] = [{ role: 'system', content: mentorSystemPrompt(ctx) }, ...toChat(escalate ? turns.slice(-4) : turns), { role: 'user', content: text }];
    const meter = { userId, kind: 'CHAT' as const };
    const reply = (escalate ? await chatWithMain(messages, 700, meter) : await chatWithMini(messages, 700, meter)).trim();

    // One INSERT gives every row the same timestamp; a millisecond step keeps the order of the conversation.
    await prisma.personalMentorMessage.createMany({
      data: [
        { lessonId, role: 'USER', content: text, createdAt: now },
        { lessonId, role: 'MENTOR', content: reply, createdAt: new Date(now.getTime() + 1) },
      ],
    });
    await prisma.personalCourse.update({ where: { id: lesson.courseId }, data: { lastActivityAt: now } });
    await compressIfNeeded(userId, lessonId, lesson.course.language, [...history, { role: 'USER', content: text, createdAt: now }, { role: 'MENTOR', content: reply, createdAt: new Date(now.getTime() + 1) }], lesson.mentorSummary, lesson.mentorSummaryUpTo);
    return { reply, escalated: escalate };
  } catch (err) {
    await refundUsage(userId, 'messages');
    throw err;
  }
}
