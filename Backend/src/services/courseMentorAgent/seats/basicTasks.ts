/**
 * Course Mentor — BASIC pass: one practice set and one homework set per lesson, generated once and shared by the whole class
 * (MentorLesson.sharedTasks), so a BASIC student costs almost no AI. MENTOR students keep their personal, adaptive tasks.
 * Exports: StoredTask, SharedTaskKind, sharedTaskSet, basicGradesThisMonth.
 * Generation itself (prompt, model, normalisation) stays in taskService.ts, which passes it in as `make`.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { monthStartUtc } from '../aiCostLedger';

export interface StoredTask {
  type: string;
  difficulty: string;
  /** Lesson topic the task checks (weak-spot tracker); absent on sets stored before topics existed. */
  topic?: string;
  content: Prisma.InputJsonValue;
  answerKey: Prisma.InputJsonValue;
}
export type SharedTaskKind = 'practice' | 'homework';
type SharedSets = Partial<Record<SharedTaskKind, StoredTask[]>>;

const setsOf = (value: unknown): SharedSets => (value && typeof value === 'object' ? (value as SharedSets) : {});

/**
 * The lesson's shared set of this kind; the first student to ask pays for its generation (`make`). Two students asking at the same
 * moment may both generate, but only the first set is kept (row lock + re-read), so the whole class always gets the same tasks.
 */
export async function sharedTaskSet(lessonId: string, kind: SharedTaskKind, make: () => Promise<StoredTask[]>): Promise<StoredTask[]> {
  const lesson = await prisma.mentorLesson.findUniqueOrThrow({ where: { id: lessonId }, select: { sharedTasks: true } });
  const existing = setsOf(lesson.sharedTasks)[kind];
  if (existing?.length) return existing;

  const made = await make();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM mentor_lessons WHERE id = ${lessonId} FOR UPDATE`);
    const fresh = await tx.mentorLesson.findUniqueOrThrow({ where: { id: lessonId }, select: { sharedTasks: true } });
    const sets = setsOf(fresh.sharedTasks);
    if (sets[kind]?.length) return sets[kind]!;
    await tx.mentorLesson.update({ where: { id: lessonId }, data: { sharedTasks: { ...sets, [kind]: made } as unknown as Prisma.InputJsonValue } });
    return made;
  });
}

/** Open answers (everything but a quiz) graded by AI for this student since the start of the calendar month (UTC). */
export async function basicGradesThisMonth(studentId: string, now = new Date()): Promise<number> {
  return prisma.mentorTask.count({
    where: { type: { not: 'QUIZ' }, gradedAt: { gte: monthStartUtc(now) }, session: { enrollment: { studentId } } },
  });
}
