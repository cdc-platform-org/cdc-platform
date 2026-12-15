/**
 * Course Mentor Agent — adaptive weak-spot practice.
 * Exports: generateRemedial, REMEDIAL_QUESTIONS, MAX_REMEDIAL_ROUNDS.
 *
 * After a wrong answer (or a topic score under the mastery bar) the student gets, on that exact topic: a short
 * re-explanation (also posted to the tutor chat) and fresh follow-up questions, round after round, until
 * topicMastery.ts says MASTERED. Cost is bounded: a round is one mini-model call, rounds per topic and session
 * are capped, and an unanswered round is returned instead of generating another.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { jsonWithModel } from './mentorModels';
import { consumeUsage } from './usageLimits';
import { loadLessonContext } from './lessonRunner';
import { buildRemedialPrompt } from './prompts/tutorPrompts';
import { generatedTaskSchema, storeGeneratedTasks } from './taskService';
import { assertCourseServing } from './enrollmentService';
import { assertLinkedCourseAccess } from '../courseAgent/progressBridge';
import { assertLessonNotPaused } from '../courseProctoring/eventLog';
import { masteryStatus } from './topicMastery';
import { publicTask, type TaskAnswerKey } from './taskView';
import { requireSeat } from './seats/seatAccess';
import { CourseMentorError } from './types';

export const REMEDIAL_QUESTIONS = 3;
export const MAX_REMEDIAL_ROUNDS = 4; // per topic and session

const remedialSchema = z.object({
  explanation: z.string().trim().min(1).max(3000),
  tasks: z.array(generatedTaskSchema).min(1).max(6),
});

export async function generateRemedial(studentId: string, sessionId: string, rawTopic: string) {
  const session = await prisma.mentorLessonSession.findUnique({ where: { id: sessionId }, include: { enrollment: { select: { studentId: true, courseId: true } } } });
  if (!session || session.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Lesson session not found.', 'NOT_FOUND');
  await assertCourseServing(session.enrollment.courseId);
  await assertLinkedCourseAccess(studentId, session.enrollment.courseId);
  const seat = await requireSeat(studentId, session.enrollment.courseId); // the seat's own daily caps and monthly AI ceiling apply
  await assertLessonNotPaused(studentId, session.enrollment.courseId, session.lessonId);
  if (session.status === 'COMPLETED') throw new CourseMentorError(409, 'This lesson is finished.', 'LESSON_DONE');

  // The topic must be one this student is actually weak on (never a free-form string chosen by the browser).
  const mastery = await prisma.mentorTopicMastery.findUnique({ where: { enrollmentId_topic: { enrollmentId: session.enrollmentId, topic: rawTopic.trim().slice(0, 120) } } });
  if (!mastery || masteryStatus(mastery) === 'MASTERED') throw new CourseMentorError(409, 'This topic is already mastered.', 'NOT_WEAK');
  const topic = mastery.topic;

  const pending = await prisma.mentorTask.findMany({ where: { sessionId, topic, isRemedial: true, gradedAt: null }, orderBy: { createdAt: 'asc' } });
  if (pending.length) return { explanation: null, tasks: pending.map(publicTask), status: masteryStatus(mastery) };
  const rounds = await prisma.mentorTask.count({ where: { sessionId, topic, isRemedial: true } });
  if (rounds >= MAX_REMEDIAL_ROUNDS * REMEDIAL_QUESTIONS) throw new CourseMentorError(409, 'Enough practice for today. Ask the teacher for help on this topic.', 'REMEDIAL_LIMIT');

  await consumeUsage(studentId, 'aiCalls', { tier: seat.limits });
  const wrong = await prisma.mentorTask.findMany({
    where: { session: { enrollmentId: session.enrollmentId }, topic, score: { lt: 80 }, gradedAt: { not: null } },
    orderBy: { gradedAt: 'desc' },
    take: 4,
    select: { type: true, content: true, answer: true, answerKey: true },
  });
  const mistakes = wrong.map((t) => {
    const content = t.content as { title?: string; options?: string[] };
    const key = t.answerKey as unknown as TaskAnswerKey;
    const idx = t.answer !== null && /^\d+$/.test(t.answer) ? Number(t.answer) : null;
    return {
      question: content.title ?? t.type,
      // Only the chosen option of a quiz (model-written text) goes into the prompt: a learner's own written answer must never reach
      // the prompt that writes answer keys (same rule as task generation).
      chosen: t.type === 'QUIZ' && idx !== null ? content.options?.[idx] ?? '' : '(written answer, not shown)',
      note: (key.lastMistakes ?? []).join('; '),
    };
  });

  const ctx = await loadLessonContext(session.enrollmentId, session.lessonId, session.locale, 3);
  // Easier first; once the learner is back above the bar once (PRACTICING) the next round is a notch harder.
  const difficulty = mastery.streak >= 1 ? 'medium' : 'easy';
  const draft = await jsonWithModel('mini', buildRemedialPrompt(ctx, { topic, count: REMEDIAL_QUESTIONS, difficulty, mistakes }), remedialSchema, 3500, { userId: studentId, kind: 'TASK' });

  const tasks = await storeGeneratedTasks(sessionId, draft.tasks.slice(0, REMEDIAL_QUESTIONS), { homework: false, remedial: true, fallbackTopic: topic, topic });
  await prisma.mentorAgentMessage.create({ data: { sessionId, role: 'mentor', content: draft.explanation } });
  return { explanation: draft.explanation, tasks, status: masteryStatus(mastery) };
}
