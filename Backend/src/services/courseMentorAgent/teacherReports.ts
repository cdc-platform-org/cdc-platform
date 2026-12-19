/**
 * Course Mentor Agent — what the teacher sees about the students (stage 3, part 1).
 * Exports: listCourseStudents, getStudentReport, getTaskAttachmentDownload.
 *
 * Read-only views built from data the lesson runner already stores:
 * enrollments, lesson sessions (score + end-of-lesson evaluation written by
 * gpt-4o), tasks with the student's answers, scores and feedback, and
 * uploaded files (served through short-lived signed URLs). Every function
 * checks that the course belongs to the calling teacher. No AI calls here.
 * The student report also carries the weak-points history: earlier answers of each task (mentor_task_attempts) and the
 * before/after mastery view (reinforcementService.ts), so the teacher sees a wrong first answer next to the later retries.
 */
import { prisma } from '../../lib/prisma';
import { masteryViewForEnrollment } from './reinforcementService';
import { getStorage } from '../storage';
import { PRODUCT_FILE_MARKER_SCHEME } from '../storage/azureBlobAdapter';
import { assertTeacherOwnsCourse } from './courseService';
import { isoDate } from './calendar';
import { CourseMentorError } from './types';
import { activeMentorPasses } from './seats/passService';
import { teacherHasTool } from './seats/teacherQuota';

export async function listCourseStudents(teacherId: string, courseId: string) {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const today = isoDate(new Date());
  const [enrollments, dueLessons, totalLessons, courseRow] = await Promise.all([
    prisma.mentorEnrollment.findMany({
      where: { courseId },
      orderBy: { joinedAt: 'asc' },
      select: {
        id: true, joinedAt: true, active: true, unlockedThrough: true,
        student: { select: { id: true, name: true, email: true } },
        sessions: { select: { status: true, score: true, startedAt: true, completedAt: true, _count: { select: { tasks: true } } } },
      },
    }),
    prisma.mentorLesson.count({ where: { courseId, date: { lte: new Date(`${today}T00:00:00.000Z`) } } }),
    prisma.mentorLesson.count({ where: { courseId } }),
    prisma.mentorCourse.findUniqueOrThrow({ where: { id: courseId }, select: { unlockedThrough: true, openAheadDays: true } }),
  ]);
  // Who has paid: with the teacher's own tool (school / pilot) the whole class is covered; otherwise each student's pass.
  const classCovered = await teacherHasTool(teacherId);
  const passes = classCovered ? new Map() : new Map(await Promise.all(enrollments.map(async (e) => [e.student.id, (await activeMentorPasses(e.student.id))[0] ?? null] as const)));
  return {
    totalLessons,
    groupUnlockedThrough: courseRow.unlockedThrough,
    openAheadDays: courseRow.openAheadDays,
    dueLessons,
    classCovered,
    students: enrollments.map((e) => {
      const pass = passes.get(e.student.id);
      const done = e.sessions.filter((s) => s.status === 'COMPLETED');
      const scored = e.sessions.filter((s) => s.score !== null);
      const last = e.sessions
        .map((s) => s.completedAt ?? s.startedAt)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      return {
        enrollmentId: e.id,
        studentId: e.student.id,
        name: e.student.name,
        email: e.student.email,
        active: e.active,
        unlockedThrough: e.unlockedThrough,
        joinedAt: e.joinedAt,
        lessonsCompleted: done.length,
        lessonsStarted: e.sessions.length,
        // Behind = fewer completed lessons than the calendar expects by today.
        behindBy: Math.max(0, dueLessons - done.length),
        averageScore: scored.length ? Math.round(scored.reduce((a, s) => a + (s.score ?? 0), 0) / scored.length) : null,
        tasksDone: e.sessions.reduce((a, s) => a + s._count.tasks, 0),
        lastActivity: last,
        pass: pass ? { tier: pass.tier, expiresAt: pass.expiresAt.toISOString() } : null,
      };
    }),
  };
}

// One student's full record: every lesson session with the evaluation and
// all tasks (question, the student's answer, score, mentor feedback, file).
export async function getStudentReport(teacherId: string, courseId: string, enrollmentId: string) {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const enrollment = await prisma.mentorEnrollment.findFirst({
    where: { id: enrollmentId, courseId },
    select: {
      id: true, joinedAt: true,
      student: { select: { name: true, email: true } },
      sessions: {
        orderBy: { lesson: { position: 'asc' } },
        select: {
          id: true, status: true, score: true, evaluation: true, startedAt: true, completedAt: true, locale: true,
          lesson: { select: { position: true, title: true, date: true, kind: true } },
          _count: { select: { messages: true } },
          tasks: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true, type: true, isHomework: true, difficulty: true, content: true, answer: true, attachment: true, score: true, feedback: true, submittedAt: true,
              topic: true, isRemedial: true,
              // Earlier answers only matter when there is more than one; the latest one is the task row itself.
              attempts: { orderBy: { attemptNo: 'asc' }, select: { attemptNo: true, kind: true, answer: true, score: true, feedback: true, createdAt: true } },
            },
          },
        },
      },
    },
  });
  if (!enrollment) throw new CourseMentorError(404, 'Student not found in this course.', 'NOT_FOUND');
  return {
    ...enrollment,
    sessions: enrollment.sessions.map((s) => ({
      ...s,
      lesson: { ...s.lesson, date: isoDate(s.lesson.date) },
      messageCount: s._count.messages,
      // The teacher gets a download link, never the raw storage marker.
      tasks: s.tasks.map((t) => ({
        ...t,
        attachment: t.attachment ? true : null,
        attempts: t.attempts.length > 1 ? t.attempts.map((a) => ({ ...a, answer: a.answer ? a.answer.slice(0, 2000) : null })) : [],
      })),
    })),
    mastery: await masteryViewForEnrollment(enrollment.id, courseId),
  };
}

export async function getTaskAttachmentDownload(teacherId: string, courseId: string, taskId: string): Promise<string> {
  await assertTeacherOwnsCourse(teacherId, courseId);
  const task = await prisma.mentorTask.findFirst({
    where: { id: taskId, session: { enrollment: { courseId } } },
    select: { attachment: true },
  });
  if (!task?.attachment) throw new CourseMentorError(404, 'File not found.', 'NOT_FOUND');
  if (!task.attachment.startsWith(PRODUCT_FILE_MARKER_SCHEME)) return task.attachment; // local dev: plain path/URL
  const key = task.attachment.slice(PRODUCT_FILE_MARKER_SCHEME.length);
  const { url } = await getStorage('private-media').getAuthorizedDownload('private-media', key, 15);
  return url;
}
