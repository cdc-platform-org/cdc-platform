/**
 * Course Mentor — who may learn in a mentor course, and at which tier ("seat").
 * Exports: Seat, SeatSource, resolveSeat, requireSeat, seatSummary.
 *
 * Order (first match wins):
 *   AGENT_COURSE  an AI-led catalog course (services/courseAgent): access is the learner's trial / learning pass, checked by
 *                 progressBridge.assertLinkedCourseAccess; the older daily caps apply (limits = null).
 *   ADMIN         the admin team, at MENTOR limits.
 *   TEACHER       the teacher holds the 'course-mentor' tool (admin, AccessGrant: a school, or a time-limited pilot): the whole
 *                 class learns at MENTOR limits without passes.
 *   PASS          the student's own BASIC / MENTOR pass (passService.ts); MENTOR wins when both run.
 *   FREE_GROUP    one of the teacher's free groups (the first 2): BASIC without a pass, for a student with a verified e-mail;
 *                 every AI call also checks the teacher's shared monthly budget (freeGroupSeat.ts, 402 FREE_GROUP_BUDGET).
 * No match -> 402 PASS_REQUIRED (403 FREE_GROUP_VERIFY_EMAIL in a free group), before any AI call. Prices and limits: config/courseMentorPricing.ts.
 */
import { prisma } from '../../../lib/prisma';
import { teacherHasTool } from './teacherQuota';
import { FREE_GROUP_SEAT, MENTOR_TIER_LIMITS, MentorPassTier, TierLimits } from '../../../config/courseMentorPricing';
import { CourseMentorError } from '../types';
import { activeMentorPasses } from './passService';
import { assertFreeGroupBudget, freeGroupWaitsForEmail, isFreeGroupCourse } from './freeGroupSeat';

export type SeatSource = 'AGENT_COURSE' | 'ADMIN' | 'TEACHER' | 'PASS' | 'FREE_GROUP';

export interface Seat {
  tier: MentorPassTier;
  source: SeatSource;
  /** null = the older per-plan caps of usageLimits.ts (AI-led catalog courses). */
  limits: TierLimits | null;
  /** End of the student's pass (PASS only). */
  expiresAt: Date | null;
}

export async function resolveSeat(studentId: string, courseId: string, now = new Date()): Promise<Seat | null> {
  const agent = await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId: courseId }, select: { id: true } });
  if (agent) return { tier: 'MENTOR', source: 'AGENT_COURSE', limits: null, expiresAt: null };

  const student = await prisma.user.findUnique({ where: { id: studentId }, select: { role: true, adminRole: true, emailVerifiedAt: true } });
  if (student && (student.adminRole || student.role === 'SuperAdmin')) return { tier: 'MENTOR', source: 'ADMIN', limits: MENTOR_TIER_LIMITS.MENTOR, expiresAt: null };

  // School / pilot plan only (admin or admin AccessGrant): see teacherHasTool.
  const course = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { teacherId: true } });
  if (course && (await teacherHasTool(course.teacherId))) {
    return { tier: 'MENTOR', source: 'TEACHER', limits: MENTOR_TIER_LIMITS.MENTOR, expiresAt: null };
  }

  const [best] = await activeMentorPasses(studentId, now);
  if (best) return { tier: best.tier, source: 'PASS', limits: MENTOR_TIER_LIMITS[best.tier], expiresAt: best.expiresAt };

  if (course && (!FREE_GROUP_SEAT.requireVerifiedEmail || student?.emailVerifiedAt) && (await isFreeGroupCourse({ id: courseId, teacherId: course.teacherId }))) {
    return { tier: FREE_GROUP_SEAT.tier, source: 'FREE_GROUP', limits: MENTOR_TIER_LIMITS[FREE_GROUP_SEAT.tier], expiresAt: null };
  }
  return null;
}

/** The seat for an AI call: refuses before any model is called (no seat, an unverified e-mail in a free group, a used-up free-group budget). */
export async function requireSeat(studentId: string, courseId: string): Promise<Seat> {
  const seat = await resolveSeat(studentId, courseId);
  const course = seat && seat.source !== 'FREE_GROUP' ? null : await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { id: true, teacherId: true } });
  if (!seat) {
    if (course && (await freeGroupWaitsForEmail(studentId, course))) {
      throw new CourseMentorError(403, 'Confirm your e-mail address to learn free in this group.', 'FREE_GROUP_VERIFY_EMAIL');
    }
    throw new CourseMentorError(402, 'A mentor pass is needed to learn in this course.', 'PASS_REQUIRED');
  }
  if (seat.source === 'FREE_GROUP' && course) await assertFreeGroupBudget(course.teacherId);
  return seat;
}

/** What the student's browser is told (no ids). */
export function seatSummary(seat: Seat | null) {
  return seat ? { tier: seat.tier, source: seat.source, expiresAt: seat.expiresAt ? seat.expiresAt.toISOString() : null } : null;
}
