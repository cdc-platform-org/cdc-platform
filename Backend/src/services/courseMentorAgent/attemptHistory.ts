/**
 * Course Mentor Agent — append-only answer history (weak-points & mastery loop).
 * Exports: saveAnswer, attemptKind, listMyTaskAttempts, AttemptKind, GradedBy.
 *
 * submitTask (taskService.ts) grades first (AI calls stay outside any transaction), then calls saveAnswer, which in ONE
 * transaction: locks the task row, writes the next MentorTaskAttempt, refreshes the task's latest-answer columns (what the
 * lesson UI shows) and updates the topic mastery (topicMastery.ts). A wrong first answer is therefore never lost when the
 * learner resubmits; "before vs after" is read from mentor_task_attempts (reinforcementService.ts, teacherReports.ts).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { recordTopicAttempt, MasteryStatus, MASTERY_BAR } from './topicMastery';
import { CourseMentorError } from './types';

export type AttemptKind = 'INITIAL' | 'RESUBMIT' | 'VARIATION';
export type GradedBy = 'AUTO_QUIZ' | 'AI' | 'NONE';

export function attemptKind(attemptNo: number, isRemedial: boolean): AttemptKind {
  if (isRemedial) return 'VARIATION';
  return attemptNo <= 1 ? 'INITIAL' : 'RESUBMIT';
}

export interface SaveAnswerInput {
  taskId: string;
  enrollmentId: string;
  lessonId: string;
  topic: string;
  isRemedial: boolean;
  answer: string | null;
  attachment: string | null;
  // null = kept for the teacher, not graded (no mastery update).
  score: number | null;
  feedback: string | null;
  mistakes: string[];
  gradedBy: GradedBy;
  // Answer key with the latest mistakes merged in (kept server-side).
  answerKey?: Prisma.InputJsonValue;
  // QUIZ (and every graded answer on BASIC): a question is graded once; a second (parallel) submit gets ALREADY_ANSWERED.
  answerOnce: boolean;
}

export async function saveAnswer(input: SaveAnswerInput) {
  return prisma.$transaction(async (tx) => {
    // Lock the task: two submits of the same task at once get consecutive attempt numbers (and only one quiz answer counts).
    const [locked] = await tx.$queryRaw<{ gradedAt: Date | null }[]>`SELECT "gradedAt" FROM "mentor_tasks" WHERE "id" = ${input.taskId} FOR UPDATE`;
    if (!locked) throw new CourseMentorError(404, 'Task not found.', 'NOT_FOUND');
    if (input.answerOnce && locked.gradedAt) throw new CourseMentorError(409, 'This question is already answered.', 'ALREADY_ANSWERED');

    const last = await tx.mentorTaskAttempt.aggregate({ where: { taskId: input.taskId }, _max: { attemptNo: true } });
    const attemptNo = (last._max.attemptNo ?? 0) + 1;
    const now = new Date();
    const graded = input.score !== null;

    await tx.mentorTaskAttempt.create({
      data: {
        taskId: input.taskId,
        enrollmentId: input.enrollmentId,
        attemptNo,
        topic: input.topic,
        kind: attemptKind(attemptNo, input.isRemedial),
        answer: input.answer,
        attachment: input.attachment,
        score: input.score,
        feedback: input.feedback,
        mistakes: input.mistakes.slice(0, 6),
        gradedBy: input.gradedBy,
      },
    });

    const task = await tx.mentorTask.update({
      where: { id: input.taskId },
      data: {
        answer: input.answer,
        attachment: input.attachment,
        score: input.score,
        feedback: input.feedback,
        submittedAt: now,
        gradedAt: graded ? now : null,
        ...(input.answerKey !== undefined ? { answerKey: input.answerKey } : {}),
      },
    });

    let weakSpot: { topic: string; status: MasteryStatus; streak: number; masteryId: string } | null = null;
    // A resubmission of a task that was already answered above the bar is history only: mastery needs new questions answered right,
    // not the same answer polished twice with the feedback pasted in. Failed resubmissions still count (they show the topic is weak).
    const passedBefore = graded && attemptNo > 1
      && (await tx.mentorTaskAttempt.count({ where: { taskId: input.taskId, attemptNo: { lt: attemptNo }, score: { gte: MASTERY_BAR } } })) > 0;
    if (graded && !passedBefore) weakSpot = await recordTopicAttempt(input.enrollmentId, input.topic, input.score as number, input.lessonId, tx);
    return { task, weakSpot, attemptNo };
  });
}

// The learner's own history of one task (oldest first). Never the answer key; the private file marker is reduced to a flag.
export async function listMyTaskAttempts(studentId: string, taskId: string) {
  const task = await prisma.mentorTask.findUnique({ where: { id: taskId }, select: { session: { select: { enrollment: { select: { studentId: true } } } } } });
  if (!task || task.session.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Task not found.', 'NOT_FOUND');
  const rows = await prisma.mentorTaskAttempt.findMany({
    where: { taskId },
    orderBy: { attemptNo: 'asc' },
    select: { attemptNo: true, kind: true, answer: true, attachment: true, score: true, feedback: true, createdAt: true },
  });
  return rows.map((r) => ({ ...r, attachment: r.attachment ? true : null }));
}
