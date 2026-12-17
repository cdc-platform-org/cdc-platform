/**
 * AI-led course - closing the course at the learner's own pace: the bridge between the AI teacher's lessons and the catalog course.
 * Exports: lessonPassBar, assertLessonPassed, markCatalogLessonDone, assertCatalogCourseAccess, assertLinkedCourseAccess.
 *
 * The certificate (and exam) gate of a catalog course counts LessonProgress of its catalog Lessons (routes/courses/examAndCertificates.ts),
 * but an AI-led course is learned in MentorLesson sessions, which never wrote that progress - so such a course could never be completed.
 * This closes the gap, with no calendar anywhere: a lesson is open as soon as the learner wants it, and the faster they finish lessons,
 * the faster the course is complete.
 *  - CourseAgentConfig.lessonPassScore (null = no bar, the old behaviour): to finish a lesson the learner needs at least that average
 *    over EVERY task of the lesson (quizzes, answers, practice, homework) - an unanswered task counts as 0, so the easy ones cannot be
 *    picked alone. Checked BEFORE the AI evaluation, so a failed attempt costs nothing, and the session stays open: the learner answers the
 *    open tasks or asks the mentor for more practice, and tries again.
 *  - MentorLesson.catalogLessonId (set when the course was created) -> finishing the lesson marks that catalog Lesson done.
 *  - assertLinkedCourseAccess: the AI teacher's endpoints re-check, on every call, that the learner still has access to the CATALOG course
 *    (enrollment, active pass or trial) - a MentorEnrollment alone must not outlive an expired trial / pass.
 * Nothing is ever un-marked here, and a missing / deleted catalog lesson only stops the bridge.
 */
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from '../courseMentorAgent/types';
import { resolveCourseAccess } from '../learning/learningAccessService';

// Few tasks must not carry a lesson: the average is taken over at least this many task slots (missing ones count as 0), so one lucky perfect
// answer is not a pass.
const MIN_TASKS_FOR_BAR = 3;

/**
 * Staff of a catalog course use its AI teacher without enrolling: the admin team (adminRole, or the SuperAdmin role - the same
 * two that resolveSeat treats as ADMIN), and - on an AI-led course only - its instructor and the teacher of the mentor course that
 * runs its AI lessons, while they still hold the Mentor role.
 * Why the limits: any approved Mentor can create a draft course of their own (instructorCourses.ts), and englishVoice checks
 * access on ANY catalog lesson - an instructor exemption there would be free AI on an unreviewed course. An AI-led course is
 * configured by an admin (CourseAgentConfig), so its staff are vetted; a former mentor / ex-admin keeps no free access.
 */
async function isCourseStaff(userId: string, courseId: string): Promise<boolean> {
  const [user, course, config] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { adminRole: true, role: true } }),
    prisma.course.findUnique({ where: { id: courseId }, select: { instructorId: true } }),
    prisma.courseAgentConfig.findUnique({ where: { courseId }, select: { mentorCourseId: true } }),
  ]);
  if (user?.adminRole || user?.role === 'SuperAdmin') return true;
  if (user?.role !== 'Mentor' || !config) return false;
  if (course?.instructorId === userId) return true;
  if (!config.mentorCourseId) return false;
  const mentorCourse = await prisma.mentorCourse.findUnique({ where: { id: config.mentorCourseId }, select: { teacherId: true } });
  return mentorCourse?.teacherId === userId;
}

/**
 * Throws 403 NOT_ENROLLED unless the user may use the catalog course (enrollment / pass / trial) or is its staff (isCourseStaff).
 * The error carries the catalog course id, so the learner's page can send them to that course to enroll.
 */
export async function assertCatalogCourseAccess(userId: string, courseId: string): Promise<void> {
  const access = await resolveCourseAccess(userId, courseId);
  if (access.allowed || (await isCourseStaff(userId, courseId))) return;
  throw new CourseMentorError(403, 'Enroll in this course to use the AI teacher.', 'NOT_ENROLLED', { courseId });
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

/**
 * Throws 409 LESSON_NOT_PASSED unless the average over EVERY task given in the session reaches the bar. Every task is mandatory: one that was not
 * answered (or not graded) counts as 0, so choosing only the easy ones cannot pass a lesson. No bar = always fine.
 */
export async function assertLessonPassed(sessionId: string, bar: number | null): Promise<void> {
  if (bar === null) return;
  const tasks = await prisma.mentorTask.findMany({ where: { sessionId }, select: { score: true } });
  const average = tasks.length ? tasks.reduce((sum, t) => sum + (t.score ?? 0), 0) / Math.max(tasks.length, MIN_TASKS_FOR_BAR) : null;
  if (average === null || average < bar) {
    const open = tasks.filter((t) => t.score === null).length;
    const now = average === null ? 'no task yet' : `now ${Math.round(average)}%; every task counts, an unanswered one as 0${open ? ` - ${open} still open` : ''}`;
    throw new CourseMentorError(409, `To finish this lesson you need at least ${bar}% on its tasks (${now}). Answer all the tasks, ask the mentor for more practice if needed, and finish again.`, 'LESSON_NOT_PASSED');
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
