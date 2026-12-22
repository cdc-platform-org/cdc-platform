/**
 * Course Mentor Agent — adaptive weak-spot practice.
 * Exports: generateRemedial, practiceWeakTopic, REMEDIAL_QUESTIONS, MAX_REMEDIAL_ROUNDS, REVIEW_ROUNDS_PER_DAY.
 *
 * After a wrong answer (or a topic score under the mastery bar) the student gets, on that exact topic: a short micro-review
 * (why it was wrong, the rule, an example) and fresh follow-up questions, round after round, until topicMastery.ts says MASTERED.
 * Two doors lead here: the open lesson (generateRemedial, by topic) and the reinforcement queue on the course page
 * (practiceWeakTopic, by mastery row id), which also works after the lesson ended. The micro-review is stored as a
 * MentorRemediation row so the queue can show it again and the teacher can read it.
 * Cost is bounded: a round is one mini-model call; rounds per topic are capped per lesson session while the lesson is open
 * and per day once it is finished; an unanswered round is returned instead of generating another. Only one round per learner and
 * topic is prepared at a time (reserveRound): two clicks or two tabs cannot both pass the caps.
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
import { MASTERY_BAR, masteryStatus } from './topicMastery';
import { publicTask, type TaskAnswerKey } from './taskView';
import { requireSeat } from './seats/seatAccess';
import { CourseMentorError } from './types';

export const REMEDIAL_QUESTIONS = 3;
export const MAX_REMEDIAL_ROUNDS = 4; // per topic and open lesson session
export const REVIEW_ROUNDS_PER_DAY = 2; // per topic and UTC day, from the queue after the lesson ended
// A reservation (MentorRemediation with an empty explanation) blocks a second round only this long: longer than a model call,
// so a request that crashed without cleaning up stops blocking the topic after a few minutes.
const IN_FLIGHT_MS = 3 * 60_000;

const remedialSchema = z.object({
  explanation: z.string().trim().min(1).max(3000),
  tasks: z.array(generatedTaskSchema).min(1).max(6),
});

type RoundSession = { id: string; lessonId: string; enrollmentId: string; status: string; locale: string; enrollment: { studentId: string; courseId: string } };
type MasteryRow = { id: string; topic: string; failures: number; streak: number; requiredStreak?: number };

const startOfUtcDay = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// Inside the open lesson: the topic comes from the browser, so it must be one this student is actually weak on.
export async function generateRemedial(studentId: string, sessionId: string, rawTopic: string) {
  const session = await prisma.mentorLessonSession.findUnique({ where: { id: sessionId }, include: { enrollment: { select: { studentId: true, courseId: true } } } });
  if (!session || session.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Lesson session not found.', 'NOT_FOUND');
  const mastery = await prisma.mentorTopicMastery.findUnique({ where: { enrollmentId_topic: { enrollmentId: session.enrollmentId, topic: rawTopic.trim().slice(0, 120) } } });
  if (!mastery) throw new CourseMentorError(409, 'This topic is already mastered.', 'NOT_WEAK');
  return runRound(studentId, session, mastery);
}

// From the reinforcement queue: the mastery row (owned by this student, in this course) picks the topic, and the lesson where
// the topic was first missed holds the practice. Older rows without that lesson use the last lesson with an answer on the topic.
export async function practiceWeakTopic(studentId: string, courseId: string, masteryId: string) {
  const mastery = await prisma.mentorTopicMastery.findUnique({ where: { id: masteryId }, include: { enrollment: { select: { id: true, studentId: true, courseId: true, active: true } } } });
  if (!mastery || mastery.enrollment.studentId !== studentId || mastery.enrollment.courseId !== courseId || !mastery.enrollment.active) {
    throw new CourseMentorError(404, 'Topic not found.', 'NOT_FOUND');
  }
  const include = { enrollment: { select: { studentId: true, courseId: true } } } as const;
  let session = mastery.sourceLessonId
    ? await prisma.mentorLessonSession.findUnique({ where: { enrollmentId_lessonId: { enrollmentId: mastery.enrollmentId, lessonId: mastery.sourceLessonId } }, include })
    : null;
  if (!session) {
    const last = await prisma.mentorTaskAttempt.findFirst({ where: { enrollmentId: mastery.enrollmentId, topic: mastery.topic }, orderBy: { createdAt: 'desc' }, select: { task: { select: { sessionId: true } } } });
    if (last) session = await prisma.mentorLessonSession.findUnique({ where: { id: last.task.sessionId }, include });
  }
  if (!session) throw new CourseMentorError(409, 'This topic has no lesson to practise in yet.', 'NO_LESSON');
  return runRound(studentId, session, mastery);
}

async function runRound(studentId: string, session: RoundSession, mastery: MasteryRow) {
  await assertCourseServing(session.enrollment.courseId);
  await assertLinkedCourseAccess(studentId, session.enrollment.courseId);
  const seat = await requireSeat(studentId, session.enrollment.courseId); // the seat's own daily caps and monthly AI ceiling apply
  await assertLessonNotPaused(studentId, session.enrollment.courseId, session.lessonId);
  if (masteryStatus(mastery) === 'MASTERED') throw new CourseMentorError(409, 'This topic is already mastered.', 'NOT_WEAK');
  const topic = mastery.topic;
  // REVIEW = the lesson is finished and the learner practises from the queue: no chat post, a per-day cap instead of the per-session one.
  const mode = session.status === 'COMPLETED' ? 'REVIEW' : 'LESSON';

  // An unanswered round is handed back (with its stored micro-review) instead of paying for a new one.
  // submittedAt: an answer kept for the teacher (BASIC without grades left) is answered, not pending, so it does not freeze the topic.
  const pending = await prisma.mentorTask.findMany({ where: { sessionId: session.id, topic, isRemedial: true, gradedAt: null, submittedAt: null }, orderBy: { createdAt: 'asc' } });
  if (pending.length) {
    const last = await prisma.mentorRemediation.findFirst({ where: { enrollmentId: session.enrollmentId, topic, explanation: { not: '' } }, orderBy: { createdAt: 'desc' }, select: { id: true, explanation: true, createdAt: true } });
    return { explanation: null, remediation: last, tasks: pending.map(publicTask), status: masteryStatus(mastery), sessionId: session.id };
  }
  const reservationId = await reserveRound(session, mastery.id, topic, mode);
  try {
    return await generateRound(studentId, session, mastery, mode, seat.limits, reservationId);
  } catch (err) {
    // The round did not happen: free the topic for the next try (the spent unit, if any, stays counted by consumeUsage).
    await prisma.mentorRemediation.deleteMany({ where: { id: reservationId, explanation: '' } }).catch(() => undefined);
    throw err;
  }
}

// Under a lock on the topic's mastery row: no other round in flight, no unanswered round, caps not reached; then a reservation row
// (empty explanation) that the caps of a parallel request already count. The lock is held only for these reads, not the model call.
async function reserveRound(session: RoundSession, masteryId: string, topic: string, mode: 'LESSON' | 'REVIEW'): Promise<string> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "mentor_topic_mastery" WHERE "id" = ${masteryId} FOR UPDATE`;
    const busy = await tx.mentorRemediation.count({ where: { enrollmentId: session.enrollmentId, topic, explanation: '', createdAt: { gte: new Date(Date.now() - IN_FLIGHT_MS) } } });
    const pending = await tx.mentorTask.count({ where: { sessionId: session.id, topic, isRemedial: true, gradedAt: null, submittedAt: null } });
    if (busy || pending) throw new CourseMentorError(409, 'This practice is being prepared. Try again in a moment.', 'ROUND_IN_PROGRESS');
    if (mode === 'LESSON') {
      const rounds = await tx.mentorTask.count({ where: { sessionId: session.id, topic, isRemedial: true } });
      if (rounds >= MAX_REMEDIAL_ROUNDS * REMEDIAL_QUESTIONS) throw new CourseMentorError(409, 'Enough practice for today. Ask the teacher for help on this topic.', 'REMEDIAL_LIMIT');
    } else {
      const today = await tx.mentorRemediation.count({ where: { enrollmentId: session.enrollmentId, topic, mode: 'REVIEW', createdAt: { gte: startOfUtcDay() } } });
      if (today >= REVIEW_ROUNDS_PER_DAY) throw new CourseMentorError(429, 'Enough practice on this topic for today. Come back tomorrow.', 'REVIEW_DAILY_LIMIT');
    }
    const row = await tx.mentorRemediation.create({
      data: { enrollmentId: session.enrollmentId, topic, sessionId: session.id, mode, locale: session.locale, explanation: '', practiceTaskIds: [] },
      select: { id: true },
    });
    return row.id;
  });
}

async function generateRound(
  studentId: string,
  session: RoundSession,
  mastery: MasteryRow,
  mode: 'LESSON' | 'REVIEW',
  limits: Awaited<ReturnType<typeof requireSeat>>['limits'],
  reservationId: string
) {
  const topic = mastery.topic;
  await consumeUsage(studentId, 'aiCalls', { tier: limits });
  const wrong = await prisma.mentorTask.findMany({
    where: { session: { enrollmentId: session.enrollmentId }, topic, score: { lt: MASTERY_BAR }, gradedAt: { not: null } },
    orderBy: { gradedAt: 'desc' },
    take: 4,
    select: { id: true, type: true, content: true, answer: true, answerKey: true },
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
      // The grader's mistake notes on a written answer are derived from the learner's own text: only quiz notes go in.
      note: t.type === 'QUIZ' ? (key.lastMistakes ?? []).join('; ') : '',
    };
  });

  const ctx = await loadLessonContext(session.enrollmentId, session.lessonId, session.locale, 3);
  // Easier first; once the learner is back above the bar once (PRACTICING) the next round is a notch harder.
  const difficulty = mastery.streak >= 1 ? 'medium' : 'easy';
  const draft = await jsonWithModel('mini', buildRemedialPrompt(ctx, { topic, count: REMEDIAL_QUESTIONS, difficulty, mistakes }), remedialSchema, 3500, { userId: studentId, kind: 'TASK', courseId: session.enrollment.courseId });

  const tasks = await storeGeneratedTasks(session.id, draft.tasks.slice(0, REMEDIAL_QUESTIONS), {
    homework: false, remedial: true, fallbackTopic: topic, topic, retryOfTaskId: wrong[0]?.id ?? null,
  });
  const remediation = await prisma.mentorRemediation.update({
    where: { id: reservationId },
    data: { triggeredByTaskId: wrong[0]?.id ?? null, explanation: draft.explanation, practiceTaskIds: tasks.map((t) => t.id) },
    select: { id: true, explanation: true, createdAt: true },
  });
  // Inside the open lesson the micro-review also goes to the tutor chat, so the conversation can continue from it.
  if (mode === 'LESSON') await prisma.mentorAgentMessage.create({ data: { sessionId: session.id, role: 'mentor', content: draft.explanation } });
  return { explanation: draft.explanation, remediation, tasks, status: masteryStatus(mastery), sessionId: session.id };
}
