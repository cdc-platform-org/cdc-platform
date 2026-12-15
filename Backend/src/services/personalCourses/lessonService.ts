/**
 * Personal courses - one lesson: read it, open it (generate its content), self-check quiz, mark done.
 * Exports: loadLesson, getLesson, openLesson, submitQuiz, checkOpenAnswer, setLessonCompleted, assertLearnable.
 *
 * Rules shared by every function: the lesson must belong to a course of the caller (404 otherwise); the lesson of a course that
 * is locked by the learner's plan (BACKLOG idea, no pass, ...) answers 403 LOCKED with the reason - a syllabus preview is all a
 * locked course shows. A COMPLETED course stays readable but read-only. The content is written ONCE (first open, one metered
 * AI call, concurrent opens share it); the quiz answer key is graded here and never sent before an attempt is submitted.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { buildLessonContent } from './generation';
import { publicLessonContent, lessonContentSchema, LessonContent, PersonalCourseError, quizAnswerKey } from './types';
import { resolvePersonalPlan, upgradeOffers } from './plan';
import { daysUntil, lockReasonOf } from './priority';
import { publicPlan } from './board';
import { checkOpenAnswerText } from './openAnswer';

const lessonInclude = {
  course: true,
  module: { select: { title: true } },
} satisfies Prisma.PersonalCourseLessonInclude;
type LessonRow = Prisma.PersonalCourseLessonGetPayload<{ include: typeof lessonInclude }>;

/** The caller's own lesson; someone else's (or an archived course's) is a plain 404. */
export async function loadLesson(userId: string, lessonId: string): Promise<LessonRow> {
  const lesson = await prisma.personalCourseLesson.findFirst({ where: { id: lessonId, course: { userId, status: { not: 'ARCHIVED' } } }, include: lessonInclude });
  if (!lesson) throw new PersonalCourseError(404, 'No such lesson.', 'NOT_FOUND');
  return lesson;
}

/** Throws 403 LOCKED unless the course can be learned now; `allowCompleted` lets a finished course be read (never changed). */
export async function assertLearnable(userId: string, lesson: LessonRow, allowCompleted = false): Promise<void> {
  const plan = await resolvePersonalPlan(userId);
  const reason = lockReasonOf(lesson.course, plan.tier);
  if (reason === null || (allowCompleted && reason === 'COMPLETED')) return;
  throw new PersonalCourseError(403, 'This course is not open for learning right now.', 'LOCKED', { reason, offers: upgradeOffers(), plan: publicPlan(plan) });
}

function parsedContent(lesson: LessonRow): LessonContent | null {
  if (!lesson.content) return null;
  const parsed = lessonContentSchema.safeParse(lesson.content);
  return parsed.success ? parsed.data : null;
}

export async function getLesson(userId: string, lessonId: string, now = new Date()) {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson, true);
  const [siblings, messages] = await Promise.all([
    prisma.personalCourseLesson.findMany({ where: { courseId: lesson.courseId }, orderBy: { orderIndex: 'asc' }, select: { id: true, orderIndex: true, completedAt: true } }),
    prisma.personalMentorMessage.findMany({ where: { lessonId }, orderBy: { createdAt: 'desc' }, take: 40, select: { id: true, role: true, content: true, createdAt: true } }),
  ]);
  const at = siblings.findIndex((s) => s.id === lessonId);
  const content = parsedContent(lesson);
  return {
    lesson: {
      id: lesson.id,
      title: lesson.title,
      objective: lesson.objective,
      minutes: lesson.minutes,
      moduleTitle: lesson.module.title,
      number: at + 1,
      total: siblings.length,
      completed: lesson.completedAt !== null,
      quizScore: lesson.quizScore,
      quizAttempts: lesson.quizAttempts,
      // When the Code Studio work was last handed in (the code itself is not sent back here).
      codeSubmittedAt: lesson.codeSubmittedAt?.toISOString() ?? null,
      prevId: siblings[at - 1]?.id ?? null,
      nextId: siblings[at + 1]?.id ?? null,
    },
    course: { id: lesson.course.id, title: lesson.course.title, goal: lesson.course.goal, status: lesson.course.status, priority: lesson.course.priority, daysLeft: daysUntil(lesson.course.deadlineAt, now) },
    // null = the lesson was not opened yet: the browser shows "Start the lesson" (one AI call).
    content: content ? publicLessonContent(content) : null,
    readOnly: lesson.course.status !== 'ACTIVE',
    messages: messages.reverse().map((m) => ({ id: m.id, role: m.role === 'USER' ? 'user' : 'mentor', text: m.content, createdAt: m.createdAt.toISOString() })),
  };
}

// Opens of the same lesson that arrive together (double click, two tabs) share ONE model call instead of paying for two.
const inFlight = new Map<string, Promise<void>>();

export async function openLesson(userId: string, lessonId: string, now = new Date()) {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson);
  if (!lesson.content) {
    const running = inFlight.get(lessonId);
    if (running) {
      await running;
    } else {
      const work = (async () => {
        const course = lesson.course;
        const total = await prisma.personalCourseLesson.count({ where: { courseId: course.id } });
        const { content } = await buildLessonContent(userId, {
          goal: course.goal,
          experienceLevel: course.experienceLevel,
          experienceNote: course.experienceNote,
          language: course.language,
          daysLeft: daysUntil(course.deadlineAt, now),
          deadlineNote: course.deadlineNote,
          courseTitle: course.title,
          moduleTitle: lesson.module.title,
          lessonTitle: lesson.title,
          objective: lesson.objective,
          lessonNumber: lesson.orderIndex + 1,
          lessonCount: total,
        });
        // Written only if nobody stored a content in the meantime (another instance): the first writer wins.
        await prisma.personalCourseLesson.updateMany({ where: { id: lessonId, content: { equals: Prisma.DbNull } }, data: { content: content as Prisma.InputJsonValue, contentAt: now } });
        await prisma.personalCourse.update({ where: { id: course.id }, data: { lastActivityAt: now } });
      })();
      inFlight.set(lessonId, work);
      try {
        await work;
      } finally {
        inFlight.delete(lessonId);
      }
    }
  }
  return getLesson(userId, lessonId, now);
}

export async function submitQuiz(userId: string, lessonId: string, answers: number[]) {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson);
  const content = parsedContent(lesson);
  if (!content) throw new PersonalCourseError(409, 'Open the lesson first.', 'LESSON_NOT_OPENED');
  const key = quizAnswerKey(content);
  if (answers.length !== key.length) throw new PersonalCourseError(400, 'Answer every question.', 'BAD_ANSWERS');
  // Everything below comes from the stored lesson content: checking a quiz never calls the AI.
  const results = key.map((k, i) => ({ correct: answers[i] === k.correctIndex, correctIndex: k.correctIndex, explanation: k.explanation, chosenNote: k.optionNotes?.[answers[i]] ?? null }));
  const score = Math.round((results.filter((r) => r.correct).length / key.length) * 100);
  // The best score only ever goes UP, decided by the database itself: two submits at once cannot overwrite a 100 with a 0.
  await prisma.personalCourseLesson.updateMany({ where: { id: lessonId, OR: [{ quizScore: null }, { quizScore: { lt: score } }] }, data: { quizScore: score } });
  const stored = await prisma.personalCourseLesson.update({ where: { id: lessonId }, data: { quizAttempts: { increment: 1 } }, select: { quizScore: true } });
  return { score, bestScore: stored.quizScore ?? score, results };
}

/** Checks the learner's own answer to an open-ended question against the stored sample (no AI, nothing stored). */
export async function checkOpenAnswer(userId: string, lessonId: string, index: number, answer: string) {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson);
  const content = parsedContent(lesson);
  if (!content) throw new PersonalCourseError(409, 'Open the lesson first.', 'LESSON_NOT_OPENED');
  const question = content.openQuestions?.[index];
  if (!question) throw new PersonalCourseError(404, 'No such question.', 'NO_QUESTION');
  return checkOpenAnswerText(answer, question);
}

/** Marks a lesson done / not done and recomputes the course progress; the last lesson finishes the course (frees the focus slot). */
export async function setLessonCompleted(userId: string, lessonId: string, completed: boolean, now = new Date()) {
  const lesson = await loadLesson(userId, lessonId);
  await assertLearnable(userId, lesson);
  if (completed && !lesson.contentAt) throw new PersonalCourseError(409, 'Open the lesson first.', 'LESSON_NOT_OPENED');
  const courseId = lesson.courseId;

  const result = await prisma.$transaction(async (tx) => {
    // Lock the course row first: two lessons marked done at the same instant (two tabs) must each see the other's write when they
    // count, otherwise both store "94 %" and the finished course stays open. The status is re-checked under the lock.
    await tx.$queryRaw`SELECT "id" FROM "personal_courses" WHERE "id" = ${courseId} FOR UPDATE`;
    const open = await tx.personalCourse.findFirst({ where: { id: courseId, status: 'ACTIVE' }, select: { id: true } });
    if (!open) throw new PersonalCourseError(409, 'This course is no longer open.', 'COURSE_CLOSED');
    const current = await tx.personalCourseLesson.findUniqueOrThrow({ where: { id: lessonId }, select: { completedAt: true } });
    if (completed !== (current.completedAt !== null)) {
      await tx.personalCourseLesson.update({ where: { id: lessonId }, data: { completedAt: completed ? now : null } });
    }
    const [total, done] = await Promise.all([tx.personalCourseLesson.count({ where: { courseId } }), tx.personalCourseLesson.count({ where: { courseId, completedAt: { not: null } } })]);
    const finished = total > 0 && done === total;
    await tx.personalCourse.update({
      where: { id: courseId },
      data: { progressPercent: total ? Math.round((done / total) * 100) : 0, lastActivityAt: now, ...(finished ? { status: 'COMPLETED', completedAt: now } : {}) },
    });
    return { total, done, finished };
  });
  return { completed, progressPercent: result.total ? Math.round((result.done / result.total) * 100) : 0, courseCompleted: result.finished };
}
