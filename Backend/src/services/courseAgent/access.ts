/**
 * AI-led course — who may use it, joining the mentor course, switching the explanation language.
 * Exports: normalizeLocale, assertAgentCourseAccess, joinAgentCourse, setSessionLocale.
 *
 * Access = a normal CourseEnrollment (one-off purchase or admin grant) or an
 * admin account. Joining creates the MentorEnrollment that the existing
 * lesson / task / report machinery works on.
 */
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from '../courseMentorAgent/types';
import { SAFE_LOCALES } from '../courseMentorAgent/lessonRunner';
import { assertCourseServing } from '../courseMentorAgent/enrollmentService';
import { resolveCourseAccess } from '../learning/learningAccessService';

export function normalizeLocale(raw: unknown, fallback = 'ka'): string {
  const l = typeof raw === 'string' ? raw.slice(0, 2).toLowerCase() : '';
  return SAFE_LOCALES.includes(l) ? l : fallback;
}

export async function assertAgentCourseAccess(userId: string, courseId: string) {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId } });
  if (!config) throw new CourseMentorError(404, 'This course has no AI teacher.', 'NO_AGENT');
  const [access, user] = await Promise.all([
    resolveCourseAccess(userId, courseId), // enrollment, an active learning pass or the free 7-day trial of this course
    prisma.user.findUnique({ where: { id: userId }, select: { adminRole: true } }),
  ]);
  if (!access.allowed && !user?.adminRole) throw new CourseMentorError(403, 'Enroll in this course to use the AI teacher.', 'NOT_ENROLLED');
  return config;
}

export async function joinAgentCourse(userId: string, courseId: string) {
  const config = await assertAgentCourseAccess(userId, courseId);
  if (!config.mentorCourseId) throw new CourseMentorError(409, 'The AI teacher for this course is not ready yet.', 'AGENT_NOT_READY');
  await assertCourseServing(config.mentorCourseId);
  const enrollment = await prisma.mentorEnrollment.upsert({
    where: { courseId_studentId: { courseId: config.mentorCourseId, studentId: userId } },
    create: { courseId: config.mentorCourseId, studentId: userId },
    update: { active: true },
  });
  return { mentorCourseId: config.mentorCourseId, enrollmentId: enrollment.id, targetLanguage: config.targetLanguage, supportedLocales: config.supportedLocales };
}

// The learner may change the explanation language at any moment; the
// practice (target) language never changes.
export async function setSessionLocale(studentId: string, sessionId: string, locale: string) {
  if (!SAFE_LOCALES.includes(locale)) throw new CourseMentorError(400, 'Unsupported language.', 'BAD_LOCALE');
  const session = await prisma.mentorLessonSession.findUnique({ where: { id: sessionId }, include: { enrollment: { select: { studentId: true } } } });
  if (!session || session.enrollment.studentId !== studentId) throw new CourseMentorError(404, 'Lesson session not found.', 'NOT_FOUND');
  await prisma.mentorLessonSession.update({ where: { id: sessionId }, data: { locale } });
  return { locale };
}
