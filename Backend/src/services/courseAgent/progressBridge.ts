/**
 * AI-led course - closing the course at the learner's own pace: the bridge between the AI teacher's lessons and the catalog course.
 * Exports: lessonPassBar, assertLessonPassed, markCatalogLessonDone, assertCatalogCourseAccess, assertLinkedCourseAccess.
 *
 * The certificate (and exam) gate of a catalog course counts LessonProgress of its catalog Lessons (routes/courses/examAndCertificates.ts),
 * but an AI-led course is learned in MentorLesson sessions, which never wrote that progress - so such a course could never be completed.
 * This closes the gap, with no calendar anywhere: a lesson is open as soon as the learner wants it, and the faster they finish lessons,
 * the faster the course is complete.
 *  - CourseAgentConfig.lessonPassScore (null = no bar, the old behaviour): to finish a lesson the learner needs at least that average
 *    on the lesson's graded tasks (quizzes, answers, practice). Checked BEFORE the AI evaluation, so a failed attempt costs nothing, and
 *    the session stays open: the learner asks the mentor for more practice and tries again.
 *  - MentorLesson.catalogLessonId (set when the course was created) -> finishing the lesson marks that catalog Lesson done.
 *  - assertLinkedCourseAccess: the AI teacher's endpoints re-check, on every call, that the learner still has access to the CATALOG course
 *    (enrollment, active pass or trial) - a MentorEnrollment alone must not outlive an expired trial / pass.
 * Nothing is ever un-marked here, and a missing / deleted catalog lesson only stops the bridge.
 */
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from '../courseMentorAgent/types';
import { resolveCourseAccess } from '../learning/learningAccessService';

// Few graded tasks must not carry a lesson: the average is taken over at least this many task slots (missing ones count as 0), so one lucky
// perfect answer is not a pass.
const MIN_TASKS_FOR_BAR = 3;

/** Throws 403 NOT_ENROLLED unless the user may use the catalog course (enrollment / pass / trial) or is an admin. */
export async function assertCatalogCourseAccess(userId: string, courseId: string): Promise<void> {
  const [access, user] = await Promise.all([
    resolveCourseAccess(userId, courseId),
    prisma.user.findUnique({ where: { id: userId }, select: { adminRole: true } }),
  ]);
  if (!access.allowed && !user?.adminRole) throw new CourseMentorError(403, 'Enroll in this course to use the AI teacher.', 'NOT_ENROLLED');
}

/** For a mentor course that belongs to an AI-led catalog course: the learner must still have access to that catalog course. Other mentor courses: no-op. */
export async function assertLinkedCourseAccess(studentId: string, mentorCourseId: string): Promise<void> {
  const config = await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId }, select: { courseId: true } });
  if (config) await assertCatalogCourseAccess(studentId, config.courseId);
}

/** The pass bar of the AI-led course that this mentor course belongs to (null = none). */
export async function lessonPassBar(mentorCourseId: string): Promise<number | null> {
  const config = await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId }, select: { lessonPassScore: true } });
  return config?.lessonPassScore ?? null;
}

/** Throws 409 LESSON_NOT_PASSED unless the graded tasks of the session reach the bar. No bar = always fine. */
export async function assertLessonPassed(sessionId: string, bar: number | null): Promise<void> {
  if (bar === null) return;
  const graded = await prisma.mentorTask.findMany({ where: { sessionId, score: { not: null } }, select: { score: true } });
  const average = graded.length ? graded.reduce((sum, t) => sum + (t.score ?? 0), 0) / Math.max(graded.length, MIN_TASKS_FOR_BAR) : null;
  if (average === null || average < bar) {
    const now = average === null ? 'no graded task yet' : `now ${Math.round(average)}%, counted over at least ${MIN_TASKS_FOR_BAR} graded tasks`;
    throw new CourseMentorError(409, `To finish this lesson you need at least ${bar}% on its tasks (${now}). Ask the mentor for more practice, answer the tasks and finish again.`, 'LESSON_NOT_PASSED');
  }
}

/** Marks the catalog Lesson that stands for this mentor lesson as done for the learner (idempotent). false = there is nothing to mark. */
export async function markCatalogLessonDone(userId: string, mentorLessonId: string, now = new Date()): Promise<boolean> {
  const lesson = await prisma.mentorLesson.findUnique({ where: { id: mentorLessonId }, select: { catalogLessonId: true } });
  if (!lesson?.catalogLessonId) return false;
  const catalog = await prisma.lesson.findUnique({ where: { id: lesson.catalogLessonId }, select: { id: true } });
  if (!catalog) return false;
  await prisma.lessonProgress.upsert({
    where: { userId_lessonId: { userId, lessonId: catalog.id } },
    create: { userId, lessonId: catalog.id, completed: true, completedAt: now },
    update: { completed: true, completedAt: now },
  });
  return true;
}
