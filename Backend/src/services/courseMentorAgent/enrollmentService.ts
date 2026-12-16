/**
 * Course Mentor Agent — students joining a course and seeing their progress.
 * Exports: joinCourseByCode, listMyCourses, getMyCourse, assertEnrolled, assertCourseServing.
 *
 * A student joins with the teacher's class code (free: joining only shows the course). Learning needs a seat, re-checked on every
 * AI call (seats/seatAccess.ts): the teacher's 'course-mentor' tool (a school / pilot) or the student's own BASIC / MENTOR pass,
 * so a lapsed pass or subscription stops the AI spend immediately. The course itself must be ACTIVE (plan approved).
 */
import { prisma } from '../../lib/prisma';
import { isoDate } from './calendar';
import { CourseMentorError } from './types';
import { assertLinkedCourseAccess } from '../courseAgent/progressBridge';
import { resolveSeat, seatSummary } from './seats/seatAccess';
import { isLessonOpen } from './lessonAccess';
import { teacherCohortLimit } from './seats/teacherQuota';

// Who pays is decided per student by the seat (seats/seatAccess.ts); this only checks the course is open for learning.
export async function assertCourseServing(courseId: string) {
  const course = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { id: true, status: true, teacherId: true } });
  if (!course || course.status !== 'ACTIVE') throw new CourseMentorError(404, 'This course is not available.', 'COURSE_NOT_ACTIVE');
  return course;
}

export async function joinCourseByCode(studentId: string, rawCode: string) {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const course = await prisma.mentorCourse.findUnique({ where: { joinCode: code }, select: { id: true, title: true, teacherId: true } });
  if (!course) throw new CourseMentorError(404, 'No course with this code.', 'BAD_CODE');
  await assertCourseServing(course.id);
  // A grant-covered class (no student pays) is bounded; a student who is already in keeps their place.
  const already = await prisma.mentorEnrollment.findUnique({ where: { courseId_studentId: { courseId: course.id, studentId } }, select: { active: true } });
  if (!already?.active) {
    const limit = await teacherCohortLimit(course.teacherId);
    if (limit !== null && (await prisma.mentorEnrollment.count({ where: { courseId: course.id, active: true } })) >= limit) {
      throw new CourseMentorError(403, `This class is full (${limit} students). Ask your teacher about a school plan.`, 'COHORT_FULL');
    }
  }
  const enrollment = await prisma.mentorEnrollment.upsert({
    where: { courseId_studentId: { courseId: course.id, studentId } },
    create: { courseId: course.id, studentId },
    update: { active: true },
  });
  return { courseId: course.id, title: course.title, enrollmentId: enrollment.id };
}

export async function assertEnrolled(studentId: string, courseId: string) {
  const enrollment = await prisma.mentorEnrollment.findUnique({ where: { courseId_studentId: { courseId, studentId } } });
  if (!enrollment || !enrollment.active) throw new CourseMentorError(404, 'You are not enrolled in this course.', 'NOT_ENROLLED');
  return enrollment;
}

export async function listMyCourses(studentId: string) {
  const rows = await prisma.mentorEnrollment.findMany({
    where: { studentId, active: true, course: { status: 'ACTIVE' } },
    include: { course: { select: { id: true, title: true, startDate: true, endDate: true, _count: { select: { lessons: true } } } } },
    orderBy: { joinedAt: 'desc' },
  });
  const done = await prisma.mentorLessonSession.groupBy({
    by: ['enrollmentId'],
    where: { enrollmentId: { in: rows.map((r) => r.id) }, status: 'COMPLETED' },
    _count: { _all: true },
  });
  const doneMap = new Map(done.map((d) => [d.enrollmentId, d._count._all]));
  return rows.map((r) => ({
    courseId: r.course.id,
    title: r.course.title,
    startDate: isoDate(r.course.startDate),
    endDate: isoDate(r.course.endDate),
    lessonCount: r.course._count.lessons,
    completedLessons: doneMap.get(r.id) ?? 0,
  }));
}

// Course overview for the student: every lesson with its date and the
// student's status/score, plus which lesson is "today" (first lesson dated
// today or earlier that isn't completed — so missed days are caught up).
export async function getMyCourse(studentId: string, courseId: string) {
  const enrollment = await assertEnrolled(studentId, courseId);
  await assertCourseServing(courseId);
  await assertLinkedCourseAccess(studentId, courseId); // AI-led course: an expired trial / pass no longer opens the lesson list
  const course = await prisma.mentorCourse.findUniqueOrThrow({
    where: { id: courseId },
    select: {
      id: true, title: true, minutesPerLesson: true, unlockedThrough: true, openAheadDays: true,
      modules: { orderBy: { position: 'asc' }, select: { id: true, position: true, title: true } },
      lessons: { orderBy: { position: 'asc' }, select: { id: true, moduleId: true, position: true, date: true, kind: true, title: true, objectives: true } },
    },
  });
  const sessions = await prisma.mentorLessonSession.findMany({
    where: { enrollmentId: enrollment.id },
    select: { lessonId: true, status: true, score: true },
  });
  // Set only for AI-led courses (services/courseAgent): the language students practise in.
  const agentConfig = await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId: courseId }, select: { targetLanguage: true } });
  // The student's seat: null = no pass yet (the page offers BASIC / MENTOR before a lesson can start).
  const seat = await resolveSeat(studentId, courseId);
  const byLesson = new Map(sessions.map((s) => [s.lessonId, s]));
  const today = isoDate(new Date());
  // Teacher-led courses release lessons by date; the teacher can unlock ahead (lessonAccess.ts). AI-led courses are self-paced: never locked.
  const lessons = course.lessons.map((l) => {
    const s = byLesson.get(l.id);
    const date = isoDate(l.date);
    const locked = !agentConfig && !isLessonOpen({ position: l.position, date }, today, { course: course.unlockedThrough, student: enrollment.unlockedThrough, openAheadDays: course.openAheadDays });
    return { ...l, date, status: s?.status ?? 'NOT_STARTED', score: s?.score ?? null, locked };
  });
  const current =
    lessons.find((l) => l.date <= today && l.status !== 'COMPLETED' && !l.locked) ??
    lessons.find((l) => l.status !== 'COMPLETED' && !l.locked) ??
    null;
  const scored = lessons.filter((l) => l.score !== null);
  return {
    id: course.id,
    title: course.title,
    minutesPerLesson: course.minutesPerLesson,
    aiLed: agentConfig ? { targetLanguage: agentConfig.targetLanguage } : null,
    seat: seatSummary(seat),
    modules: course.modules,
    lessons,
    currentLessonId: current?.id ?? null,
    progress: {
      completed: lessons.filter((l) => l.status === 'COMPLETED').length,
      total: lessons.length,
      dueByToday: lessons.filter((l) => l.date <= today).length,
      averageScore: scored.length ? Math.round(scored.reduce((a, l) => a + (l.score ?? 0), 0) / scored.length) : null,
    },
  };
}
