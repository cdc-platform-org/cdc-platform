/**
 * Lecturer grading - what the admin screen lists: the courses whose certificate needs an exam, and each course's
 * students with their four readiness pillars and the lecturer's own grade.
 * Exports: GRADING_PAGE_SIZE, listGradableCourses, listCourseStudentsForGrading.
 *
 * Read-only: the grade itself is written by recordLecturerEvaluation (readinessScoringService).
 * A student is anyone with an enrollment OR a readiness record (pass / trial users have no enrollment row).
 */
import { prisma } from '../../lib/prisma';
import { computeCourseReadiness, EXAM_ELIGIBILITY_THRESHOLD } from '../readinessScoringService';

export const GRADING_PAGE_SIZE = 20;

export async function listGradableCourses() {
  const courses = await prisma.course.findMany({
    where: { exam: { isNot: null } },
    orderBy: { title: 'asc' },
    select: { id: true, title: true, status: true },
  });
  return courses;
}

export async function listCourseStudentsForGrading(courseId: string, options: { search?: string; page?: number } = {}) {
  const [enrolled, records] = await Promise.all([
    prisma.courseEnrollment.findMany({ where: { courseId }, select: { userId: true } }),
    prisma.courseReadinessRecord.findMany({
      where: { courseId },
      select: { userId: true, lecturerEvaluatedById: true, lecturerNote: true, lecturerName: true },
    }),
  ]);
  const recordOf = new Map(records.map((r) => [r.userId, r]));
  const ids = [...new Set([...enrolled.map((e) => e.userId), ...recordOf.keys()])];
  const search = options.search?.trim();
  const users = await prisma.user.findMany({
    where: {
      id: { in: ids },
      adminRole: null, // staff open courses to check them; they are not students to grade
      ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' as const } }, { email: { contains: search, mode: 'insensitive' as const } }] } : {}),
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, email: true },
  });
  // Waiting students first; the sort is stable, so names stay in order within each group.
  const graded = (id: string) => (recordOf.get(id)?.lecturerEvaluatedById ? 1 : 0);
  users.sort((a, b) => graded(a.id) - graded(b.id));

  const pages = Math.max(1, Math.ceil(users.length / GRADING_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(options.page ?? 1) || 1));
  const students = await Promise.all(
    users.slice((page - 1) * GRADING_PAGE_SIZE, page * GRADING_PAGE_SIZE).map(async (user) => {
      const scores = (await computeCourseReadiness(user.id, courseId))!.scores;
      const record = recordOf.get(user.id);
      const isGraded = Boolean(record?.lecturerEvaluatedById);
      return {
        studentId: user.id,
        name: user.name,
        email: user.email,
        ...scores,
        eligibleForExam: scores.totalScore >= EXAM_ELIGIBILITY_THRESHOLD,
        graded: isGraded,
        lecturerNote: isGraded ? record!.lecturerNote : null,
        lecturerName: isGraded ? record!.lecturerName : null,
      };
    }),
  );
  return { students, total: users.length, page, pages, threshold: EXAM_ELIGIBILITY_THRESHOLD };
}
