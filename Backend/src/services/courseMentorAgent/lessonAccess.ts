/**
 * Course Mentor Agent — which lessons a student may open today (calendar lock + teacher unlocks).
 * Exports: isLessonOpen, dueThroughPosition, assertLessonOpen, courseUsesCalendarLock, unlockLessons, setOpenAheadDays,
 * MAX_OPEN_AHEAD_DAYS, UnlockInput.
 *
 * A teacher-led course releases one lesson per class day: a lesson opens on its date. A student who finishes
 * early is held back by that lock, so the teacher can lift it: for the whole group or one student, for "the next
 * lesson" or "everything". The override is a single number (lessons with position <= it are open), stored on
 * MentorCourse (group) and MentorEnrollment (one student) - no per-lesson rows to keep in sync. Besides that manual
 * unlock the teacher can set `openAheadDays` on the group: every lesson then opens that many days before its date
 * (e.g. 1 = tomorrow's lesson is open today, so students can prepare). AI-led catalog
 * courses (CourseAgentConfig) are self-paced and never locked. The check is deterministic; no model decides access.
 */
import { prisma } from '../../lib/prisma';
import { addDaysIso, isoDate } from './calendar';
import { assertTeacherOwnsCourse } from './courseService';
import { CourseMentorError } from './types';

export const MAX_OPEN_AHEAD_DAYS = 7;

export interface UnlockInput {
  scope: 'group' | 'student';
  enrollmentId?: string;
  // next = one more lesson than is open now, all = every lesson, reset = back to the calendar.
  mode: 'next' | 'all' | 'reset';
}

// Pure: is this lesson open? (today and unlock values are plain data so it is trivially testable.)
export function isLessonOpen(
  lesson: { position: number; date: string },
  today: string,
  unlocks: { course: number; student: number; openAheadDays?: number },
): boolean {
  const horizon = unlocks.openAheadDays ? addDaysIso(today, unlocks.openAheadDays) : today;
  return lesson.date <= horizon || lesson.position <= unlocks.course || lesson.position <= unlocks.student;
}

// Highest lesson position whose date has come (lessons are ordered by date, so this is "how far the calendar is").
export function dueThroughPosition(lessons: { position: number; date: string }[], today: string): number {
  return lessons.reduce((max, l) => (l.date <= today && l.position > max ? l.position : max), 0);
}

export async function courseUsesCalendarLock(courseId: string): Promise<boolean> {
  const agent = await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId: courseId }, select: { id: true } });
  return !agent;
}

// Throws 403 LESSON_LOCKED when the lesson is still behind the calendar and the teacher has not unlocked it.
export async function assertLessonOpen(enrollmentId: string, courseId: string, lessonId: string): Promise<void> {
  if (!(await courseUsesCalendarLock(courseId))) return;
  const [lesson, course, enrollment] = await Promise.all([
    prisma.mentorLesson.findFirst({ where: { id: lessonId, courseId }, select: { position: true, date: true } }),
    prisma.mentorCourse.findUniqueOrThrow({ where: { id: courseId }, select: { unlockedThrough: true, openAheadDays: true } }),
    prisma.mentorEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { unlockedThrough: true } }),
  ]);
  if (!lesson) throw new CourseMentorError(404, 'Lesson not found.', 'NOT_FOUND');
  const open = isLessonOpen({ position: lesson.position, date: isoDate(lesson.date) }, isoDate(new Date()), { course: course.unlockedThrough, student: enrollment.unlockedThrough, openAheadDays: course.openAheadDays });
  if (!open) throw new CourseMentorError(403, 'This lesson opens on its date. Ask your teacher to unlock it.', 'LESSON_LOCKED');
}

// Teacher action. Returns the new "open through" position of the changed scope.
export async function unlockLessons(teacherId: string, courseId: string, input: UnlockInput): Promise<{ unlockedThrough: number; totalLessons: number }> {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const [lessons, course] = await Promise.all([
    prisma.mentorLesson.findMany({ where: { courseId }, select: { position: true, date: true } }),
    prisma.mentorCourse.findUniqueOrThrow({ where: { id: courseId }, select: { unlockedThrough: true, openAheadDays: true } }),
  ]);
  const total = lessons.length;
  // "Next" continues from what is already open, including lessons the open-ahead setting opens automatically.
  const due = dueThroughPosition(lessons.map((l) => ({ position: l.position, date: isoDate(l.date) })), addDaysIso(isoDate(new Date()), course.openAheadDays));

  let enrollment: { id: string; unlockedThrough: number } | null = null;
  if (input.scope === 'student') {
    if (!input.enrollmentId) throw new CourseMentorError(400, 'Choose a student.', 'VALIDATION_ERROR');
    enrollment = await prisma.mentorEnrollment.findFirst({ where: { id: input.enrollmentId, courseId }, select: { id: true, unlockedThrough: true } });
    if (!enrollment) throw new CourseMentorError(404, 'Student not found in this course.', 'NOT_FOUND');
  }

  const current = Math.max(due, course.unlockedThrough, enrollment?.unlockedThrough ?? 0);
  const target = input.mode === 'reset' ? 0 : input.mode === 'all' ? total : Math.min(total, current + 1);

  if (enrollment) {
    await prisma.mentorEnrollment.update({ where: { id: enrollment.id }, data: { unlockedThrough: target } });
  } else {
    await prisma.mentorCourse.update({ where: { id: courseId }, data: { unlockedThrough: target } });
  }
  return { unlockedThrough: target, totalLessons: total };
}

// Teacher action: open every lesson `days` days before its date for the whole group (0 = back to "on the day").
export async function setOpenAheadDays(teacherId: string, courseId: string, days: number): Promise<{ openAheadDays: number }> {
  await assertTeacherOwnsCourse(teacherId, courseId);
  if (!Number.isInteger(days) || days < 0 || days > MAX_OPEN_AHEAD_DAYS) {
    throw new CourseMentorError(400, `Choose 0 to ${MAX_OPEN_AHEAD_DAYS} days.`, 'VALIDATION_ERROR');
  }
  await prisma.mentorCourse.update({ where: { id: courseId }, data: { openAheadDays: days } });
  return { openAheadDays: days };
}
