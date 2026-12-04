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
 * No match -> 402 PASS_REQUIRED, before any AI call. Prices and limits: config/courseMentorPricing.ts.
 */
import { prisma } from '../../../lib/prisma';
import { teacherHasTool } from './teacherQuota';
import { MENTOR_TIER_LIMITS, MentorPassTier, TierLimits } from '../../../config/courseMentorPricing';
import { CourseMentorError } from '../types';
import { activeMentorPasses } from './passService';

export type SeatSource = 'AGENT_COURSE' | 'ADMIN' | 'TEACHER' | 'PASS';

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

  const student = await prisma.user.findUnique({ where: { id: studentId }, select: { role: true, adminRole: true } });
  if (student && (student.adminRole || student.role === 'SuperAdmin')) return { tier: 'MENTOR', source: 'ADMIN', limits: MENTOR_TIER_LIMITS.MENTOR, expiresAt: null };

  // School / pilot plan only (admin or admin AccessGrant): see teacherHasTool.
  const course = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { teacherId: true } });
  if (course && (await teacherHasTool(course.teacherId))) {
    return { tier: 'MENTOR', source: 'TEACHER', limits: MENTOR_TIER_LIMITS.MENTOR, expiresAt: null };
  }

  const [best] = await activeMentorPasses(studentId, now);
  if (best) return { tier: best.tier, source: 'PASS', limits: MENTOR_TIER_LIMITS[best.tier], expiresAt: best.expiresAt };
  return null;
}

export async function requireSeat(studentId: string, courseId: string): Promise<Seat> {
  const seat = await resolveSeat(studentId, courseId);
  if (!seat) throw new CourseMentorError(402, 'A mentor pass is needed to learn in this course.', 'PASS_REQUIRED');
  return seat;
}

/** What the student's browser is told (no ids). */
export function seatSummary(seat: Seat | null) {
  return seat ? { tier: seat.tier, source: seat.source, expiresAt: seat.expiresAt ? seat.expiresAt.toISOString() : null } : null;
}
