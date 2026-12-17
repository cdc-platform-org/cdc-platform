/**
 * Course Mentor — how many students one teacher-led group (MentorCourse) may hold, and the atomic join that keeps it.
 * Exports: GroupKind, groupKindsForTeacher, groupStudentLimit, groupCapacity, capacitiesForTeacher, enrollWithinLimit.
 *
 * Why a row lock: "count, then insert" lets two parallel joins both see 29 students and both get in. enrollWithinLimit takes
 * SELECT ... FOR UPDATE on the group's own row inside one transaction, so joins to the SAME group queue up while other groups
 * are untouched. The limits live in config/courseMentorPricing.ts (MENTOR_GROUP_MAX_STUDENTS, free and paid apart).
 *
 * AI-led catalog courses (a CourseAgentConfig points at the MentorCourse) are self-paced products every buyer joins; they are not
 * groups of one teacher and have no limit (limit = null).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { FREE_TEACHER_LIMITS, MENTOR_GROUP_MAX_STUDENTS } from '../../../config/courseMentorPricing';
import { CourseMentorError } from '../types';

export type GroupKind = 'free' | 'paid';

export interface GroupCapacity {
  kind: GroupKind;
  used: number;
  max: number;
  full: boolean;
}

/** 'free' for the teacher's first FREE_TEACHER_LIMITS.courses groups (oldest first), 'paid' for every one after that. */
export async function groupKindsForTeacher(teacherId: string): Promise<Map<string, GroupKind>> {
  const groups = await prisma.mentorCourse.findMany({
    where: { teacherId, libraryOf: { is: null } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  return new Map(groups.map((g, i) => [g.id, i < FREE_TEACHER_LIMITS.courses ? 'free' : 'paid'] as const));
}

async function isSelfPacedCatalogCourse(courseId: string): Promise<boolean> {
  return (await prisma.courseAgentConfig.count({ where: { mentorCourseId: courseId } })) > 0;
}

/** Student limit of one group; null = not a teacher group (AI-led catalog course), nothing to cap. */
export async function groupStudentLimit(course: { id: string; teacherId: string }): Promise<number | null> {
  if (await isSelfPacedCatalogCourse(course.id)) return null;
  const kind = (await groupKindsForTeacher(course.teacherId)).get(course.id) ?? 'paid';
  return MENTOR_GROUP_MAX_STUDENTS[kind];
}

/** Counter for the teacher's screens ("12 / 30"); null for a self-paced catalog course. */
export async function groupCapacity(course: { id: string; teacherId: string }): Promise<GroupCapacity | null> {
  return (await capacitiesForTeacher(course.teacherId, [course.id])).get(course.id) ?? null;
}

/** Counters of several of one teacher's groups with two queries (the group list must not run N queries). */
export async function capacitiesForTeacher(teacherId: string, courseIds: string[]): Promise<Map<string, GroupCapacity>> {
  const [kinds, counts, selfPaced] = await Promise.all([
    groupKindsForTeacher(teacherId),
    prisma.mentorEnrollment.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds }, active: true }, _count: { _all: true } }),
    prisma.courseAgentConfig.findMany({ where: { mentorCourseId: { in: courseIds } }, select: { mentorCourseId: true } }),
  ]);
  const skip = new Set(selfPaced.map((s) => s.mentorCourseId));
  const used = new Map(counts.map((c) => [c.courseId, c._count._all]));
  const result = new Map<string, GroupCapacity>();
  for (const id of courseIds) {
    if (skip.has(id)) continue;
    const kind = kinds.get(id) ?? 'paid';
    const max = MENTOR_GROUP_MAX_STUDENTS[kind];
    const n = used.get(id) ?? 0;
    result.set(id, { kind, used: n, max, full: n >= max });
  }
  return result;
}

/**
 * Enrols (or re-activates) a student in a group without ever passing the group's limit, however many joins arrive at once.
 * A student who is already active keeps their place even when the group is full. Throws 409 GROUP_FULL when there is no room.
 */
export async function enrollWithinLimit(course: { id: string; teacherId: string }, studentId: string) {
  const limit = await groupStudentLimit(course);
  // A whole class may join at once and the joins queue on the row lock; the wait counts toward the transaction, so it is allowed longer
  // than Prisma's defaults (2 s for a connection, 5 s per transaction) - a slow database must not turn the last joiners into errors.
  return prisma.$transaction(async (tx) => {
    if (limit !== null) {
      // Serialises joins to this group: the next one waits here until this transaction has committed its enrolment.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "mentor_courses" WHERE id = ${course.id} FOR UPDATE`);
      const already = await tx.mentorEnrollment.findUnique({ where: { courseId_studentId: { courseId: course.id, studentId } }, select: { active: true } });
      if (!already?.active && (await tx.mentorEnrollment.count({ where: { courseId: course.id, active: true } })) >= limit) {
        throw new CourseMentorError(409, `This group is full (${limit} students).`, 'GROUP_FULL');
      }
    }
    return tx.mentorEnrollment.upsert({
      where: { courseId_studentId: { courseId: course.id, studentId } },
      create: { courseId: course.id, studentId },
      update: { active: true },
    });
  }, { maxWait: 15_000, timeout: 20_000 });
}
