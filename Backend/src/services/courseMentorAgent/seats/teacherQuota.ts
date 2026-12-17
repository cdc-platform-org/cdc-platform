/**
 * Course Mentor — the free teacher plan. A teacher without the 'course-mentor' tool (admin / AccessGrant, e.g. a school or a pilot)
 * may still build courses for students who buy their own passes, within FREE_TEACHER_LIMITS (config/courseMentorPricing.ts):
 * planning and OCR are paid by us, so they are bounded, and counted per teacher (MentorTeacherUsage) so deleting a course gives
 * nothing back. Every limit is checked on the server before the AI call.
 * Exports: TeacherQuota, teacherHasTool, teacherCohortLimit, getTeacherQuota, assertCanCreateCourse, enforceCourseLimit, claimPlanRun, releasePlanRun,
 * reserveOcrPages.
 */
import { prisma } from '../../../lib/prisma';
import { resolveDigitalToolAccess } from '../../marketplace/digitalToolAccessService';
import { FREE_GROUP_SEAT, FREE_TEACHER_LIMITS, MENTOR_GROUP_MAX_STUDENTS, MENTOR_PASS_PRICE_MINOR, TEACHER_COHORT_MAX_STUDENTS } from '../../../config/courseMentorPricing';
import { CourseMentorError } from '../types';

export interface TeacherQuota {
  /** true = the teacher holds the tool: no free-plan limits, and the whole class learns without passes. */
  unlimited: boolean;
  courses: { used: number; limit: number };
  ocrPages: { used: number; limit: number };
  planRuns: { used: number; limit: number };
  /** What ONE learner pays for the Mentor pass per 30 days (minor units): a per-learner fee, never a group bundle. */
  learnerPriceMinor: number;
  /** Students a grant-covered class may seat without passes (null = no cohort limit). */
  cohortLimit: number | null;
  /** The free groups (seats/freeGroupSeat.ts): the first `groups` groups seat up to `maxStudents` each at `tier`, no pass needed. */
  freeGroups: { groups: number; maxStudents: number; tier: string };
}

/**
 * The school / pilot plan: an admin, or an admin-issued AccessGrant for 'course-mentor'. Deliberately narrower than general tool
 * access: a trial, the 29 GEL AI tools pass or a course that lists the tool must not make a teacher "unlimited", because an unlimited
 * teacher seats a whole class at MENTOR limits on our AI budget.
 */
export async function teacherHasTool(teacherId: string): Promise<boolean> {
  const teacher = await prisma.user.findUnique({ where: { id: teacherId }, select: { email: true } });
  if (!teacher) return false;
  const access = await resolveDigitalToolAccess(teacherId, teacher.email, 'course-mentor');
  return access.allowed && (access.source === 'ADMIN' || access.source === 'GRANT');
}

/**
 * Plan-card figure only: the class size of an admin-issued grant (a school / pilot with no payer per student), null otherwise.
 * The cap that is ENFORCED on every teacher-led group is in seats/groupCapacity.ts (MENTOR_GROUP_MAX_STUDENTS).
 */
export async function teacherCohortLimit(teacherId: string): Promise<number | null> {
  const teacher = await prisma.user.findUnique({ where: { id: teacherId }, select: { email: true } });
  if (!teacher) return null;
  const access = await resolveDigitalToolAccess(teacherId, teacher.email, 'course-mentor');
  return access.allowed && access.source === 'GRANT' ? TEACHER_COHORT_MAX_STUDENTS : null;
}

/** Creates the teacher's counter row if missing; safe when called in parallel (an upsert is not: both may try to insert). */
async function ensureUsageRow(teacherId: string): Promise<void> {
  await prisma.mentorTeacherUsage.createMany({ data: [{ teacherId }], skipDuplicates: true });
}

async function usageOf(teacherId: string) {
  return (await prisma.mentorTeacherUsage.findUnique({ where: { teacherId } })) ?? { ocrPages: 0, planRuns: 0 };
}

export async function getTeacherQuota(teacherId: string): Promise<TeacherQuota> {
  const [unlimited, courses, usage, cohortLimit] = await Promise.all([teacherHasTool(teacherId), prisma.mentorCourse.count({ where: { teacherId } }), usageOf(teacherId), teacherCohortLimit(teacherId)]);
  return {
    unlimited,
    courses: { used: courses, limit: FREE_TEACHER_LIMITS.courses },
    ocrPages: { used: usage.ocrPages, limit: FREE_TEACHER_LIMITS.ocrPages },
    planRuns: { used: usage.planRuns, limit: FREE_TEACHER_LIMITS.planRuns },
    learnerPriceMinor: MENTOR_PASS_PRICE_MINOR.MENTOR,
    cohortLimit,
    freeGroups: { groups: FREE_TEACHER_LIMITS.courses, maxStudents: MENTOR_GROUP_MAX_STUDENTS.free, tier: FREE_GROUP_SEAT.tier },
  };
}

export async function assertCanCreateCourse(teacherId: string): Promise<void> {
  if (await teacherHasTool(teacherId)) return;
  if ((await prisma.mentorCourse.count({ where: { teacherId } })) >= FREE_TEACHER_LIMITS.courses) {
    throw new CourseMentorError(403, `The free plan allows ${FREE_TEACHER_LIMITS.courses} courses. Delete one or contact us for a school plan.`, 'FREE_LIMIT_COURSES');
  }
}

/**
 * Runs after a course was created: the count check above is not atomic, so parallel creates could pass it together. The courses
 * beyond the limit (by creation order) are deleted again and the caller gets FREE_LIMIT_COURSES.
 */
export async function enforceCourseLimit(teacherId: string, courseId: string): Promise<void> {
  if (await teacherHasTool(teacherId)) return;
  const mine = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { createdAt: true } });
  if (!mine) return;
  const before = await prisma.mentorCourse.count({
    where: { teacherId, OR: [{ createdAt: { lt: mine.createdAt } }, { createdAt: mine.createdAt, id: { lt: courseId } }] },
  });
  if (before >= FREE_TEACHER_LIMITS.courses) {
    await prisma.mentorCourse.delete({ where: { id: courseId } }).catch(() => undefined);
    throw new CourseMentorError(403, `The free plan allows ${FREE_TEACHER_LIMITS.courses} courses. Delete one or contact us for a school plan.`, 'FREE_LIMIT_COURSES');
  }
}

/**
 * Counts one planner run. For a free teacher the increment happens only below the cap, in one statement, so two parallel requests
 * cannot both pass the last free run. Returns whether a run was counted (releasePlanRun gives it back when the start then fails).
 */
export async function claimPlanRun(teacherId: string): Promise<boolean> {
  if (await teacherHasTool(teacherId)) return false;
  await ensureUsageRow(teacherId);
  const claimed = await prisma.mentorTeacherUsage.updateMany({
    where: { teacherId, planRuns: { lt: FREE_TEACHER_LIMITS.planRuns } },
    data: { planRuns: { increment: 1 } },
  });
  if (!claimed.count) {
    throw new CourseMentorError(403, `The free plan allows ${FREE_TEACHER_LIMITS.planRuns} plan generations. Contact us for a school plan.`, 'FREE_LIMIT_PLANS');
  }
  return true;
}

export async function releasePlanRun(teacherId: string): Promise<void> {
  await prisma.mentorTeacherUsage.updateMany({ where: { teacherId, planRuns: { gt: 0 } }, data: { planRuns: { decrement: 1 } } });
}

/** Most pages one document may reserve, so a single upload cannot lock the whole free budget while it runs. */
const MAX_OCR_RESERVE = 50;

export interface OcrReservation {
  /** Page limit for this document: undefined = no free-plan limit, 0 = budget used up. */
  limit: number | undefined;
  /** Books the pages the OCR model really transcribed and gives the rest of the reservation back. Never throws. */
  settle: (usedPages: number) => Promise<void>;
}

/**
 * Reserves OCR pages for one document BEFORE extraction (an atomic compare-and-set on the teacher's counter), so parallel uploads
 * cannot each see the full free budget. A teacher with the plan is not limited; their pages are still counted.
 */
export async function reserveOcrPages(courseId: string): Promise<OcrReservation> {
  const course = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { teacherId: true } });
  if (!course) return { limit: 0, settle: async () => undefined };
  const teacherId = course.teacherId;
  const book = async (delta: number) => {
    if (!delta) return;
    try {
      await ensureUsageRow(teacherId);
      await prisma.mentorTeacherUsage.update({ where: { teacherId }, data: { ocrPages: { increment: delta } } });
    } catch (err) {
      console.error('[courseMentor/teacherQuota] could not book OCR pages:', err instanceof Error ? err.message : err);
    }
  };
  if (await teacherHasTool(teacherId)) return { limit: undefined, settle: (used) => book(used) };

  await ensureUsageRow(teacherId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const used = (await usageOf(teacherId)).ocrPages;
    const want = Math.min(MAX_OCR_RESERVE, FREE_TEACHER_LIMITS.ocrPages - used);
    if (want <= 0) return { limit: 0, settle: async () => undefined };
    const claimed = await prisma.mentorTeacherUsage.updateMany({ where: { teacherId, ocrPages: used }, data: { ocrPages: used + want } });
    if (claimed.count) {
      return { limit: want, settle: (pages) => book(Math.min(pages, want) - want) };
    }
  }
  return { limit: 0, settle: async () => undefined }; // heavy contention: treat as no budget rather than over-spend
}
