/**
 * Course Mentor — the free BASIC seat of a teacher's free groups (owner decision 2026-12-17, config FREE_GROUP_SEAT).
 * Exports: isFreeGroupCourse, freeGroupWaitsForEmail, freeGroupsAiUsedMicroUsd, assertFreeGroupBudget.
 *
 * Who gets it is decided in seatAccess.ts (after the school seat and the student's own pass, which win). This file holds the two
 * abuse bounds: the group must be one of the teacher's 'free' groups (groupCapacity.ts), and all free groups of one teacher share
 * one AI budget per calendar month. The budget counts each student's month in the AI ledger up to the BASIC ceiling only: a student's
 * other AI use (an AI-led course, a personal course) cannot drain a teacher's pool, and the BASIC ceiling stops that student anyway.
 */
import { prisma } from '../../../lib/prisma';
import { USD_TO_GEL } from '../../../config/aiCostBudget';
import { FREE_GROUP_SEAT, MENTOR_PASS_NOTE, MENTOR_PASS_TIERS, MENTOR_TIER_LIMITS, mentorPassGrantKey } from '../../../config/courseMentorPricing';
import { monthStartUtc } from '../aiCostLedger';
import { CourseMentorError } from '../types';
import { groupKindsForTeacher } from './groupCapacity';

const gelToMicroUsd = (gel: number): number => Math.round((gel / USD_TO_GEL) * 1_000_000);

/** True for a group among the teacher's first FREE_TEACHER_LIMITS.courses groups (self-paced catalog courses never reach here). */
export async function isFreeGroupCourse(course: { id: string; teacherId: string }): Promise<boolean> {
  return (await groupKindsForTeacher(course.teacherId)).get(course.id) === 'free';
}

/** True when the only thing between this student and the free seat is an unconfirmed e-mail address (the page then says so). */
export async function freeGroupWaitsForEmail(studentId: string, course: { id: string; teacherId: string }): Promise<boolean> {
  if (!FREE_GROUP_SEAT.requireVerifiedEmail) return false;
  const student = await prisma.user.findUnique({ where: { id: studentId }, select: { emailVerifiedAt: true } });
  return !!student && !student.emailVerifiedAt && (await isFreeGroupCourse(course));
}

/** AI spent this calendar month on the teacher's free-group seats (micro-USD), each student counted up to the BASIC ceiling. */
export async function freeGroupsAiUsedMicroUsd(teacherId: string, now = new Date()): Promise<number> {
  const kinds = await groupKindsForTeacher(teacherId);
  const freeIds = [...kinds].filter(([, kind]) => kind === 'free').map(([id]) => id);
  if (!freeIds.length) return 0;
  const rows = await prisma.mentorEnrollment.findMany({ where: { courseId: { in: freeIds }, active: true }, select: { studentId: true }, distinct: ['studentId'] });
  const studentIds = rows.map((r) => r.studentId);
  if (!studentIds.length) return 0;
  // A student with a running pass of their own pays for their AI: not part of the teacher's free pool (same rule as activeMentorPasses).
  const passes = await prisma.accessGrant.findMany({
    where: {
      userId: { in: studentIds }, resourceType: 'DIGITAL_TOOL', resourceId: { in: MENTOR_PASS_TIERS.map(mentorPassGrantKey) },
      revokedAt: null, note: { startsWith: MENTOR_PASS_NOTE }, expiresAt: { gt: now },
    },
    select: { userId: true, startsAt: true },
  });
  const paying = new Set(passes.filter((p) => !p.startsAt || p.startsAt <= now).map((p) => p.userId));
  const free = studentIds.filter((id) => !paying.has(id));
  if (!free.length) return 0;
  const spent = await prisma.mentorAiUsage.groupBy({ by: ['userId'], where: { userId: { in: free }, createdAt: { gte: monthStartUtc(now) } }, _sum: { costMicroUsd: true } });
  const perStudentCap = gelToMicroUsd(MENTOR_TIER_LIMITS[FREE_GROUP_SEAT.tier].monthlyCapGel);
  return spent.reduce((sum, s) => sum + Math.min(s._sum.costMicroUsd ?? 0, perStudentCap), 0);
}

/** Refuses a free-group AI call once the teacher's shared monthly budget is used up (402: the student's own pass still works). */
export async function assertFreeGroupBudget(teacherId: string, now = new Date()): Promise<void> {
  if ((await freeGroupsAiUsedMicroUsd(teacherId, now)) >= gelToMicroUsd(FREE_GROUP_SEAT.teacherMonthlyAiCapGel)) {
    throw new CourseMentorError(402, "This free group's AI budget for the month is used up. It renews next month; a Mentor pass works now.", 'FREE_GROUP_BUDGET');
  }
}
