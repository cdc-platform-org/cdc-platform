/**
 * Course proctoring (Focus Guard) — which courses are guarded and with what limit.
 * Exports: ProctoringPolicy, resolveProctoringPolicy, proctoringPolicyForMentorCourse, isGuardedCourse.
 *
 * A course is guarded only when it is an individual AI-agent course AND the admin left the guard on
 * (Course.deliveryMode / proctoringEnabled). A live workshop never is, whatever proctoringEnabled says, so the
 * column default (true) changes nothing for the courses that existed before the field.
 * The AI mentor's lessons live under a MentorCourse; this maps both ids to the catalog Course that owns the setting.
 */
import { prisma } from '../../lib/prisma';

export interface ProctoringPolicy {
  /** Catalog course id (Course.id). */
  courseId: string;
  /** The MentorCourse that holds the AI lessons, when the course has an AI teacher set up. */
  mentorCourseId: string | null;
  enabled: boolean;
  maxWarnings: number;
}

const COURSE_SELECT = {
  id: true,
  deliveryMode: true,
  proctoringEnabled: true,
  proctoringMaxWarnings: true,
  agentConfig: { select: { mentorCourseId: true } },
} as const;

interface CourseRow {
  id: string;
  deliveryMode: 'LIVE_WORKSHOP' | 'AI_AGENT_COURSE';
  proctoringEnabled: boolean;
  proctoringMaxWarnings: number;
  agentConfig: { mentorCourseId: string | null } | null;
}

export function isGuardedCourse(course: { deliveryMode: string; proctoringEnabled: boolean }): boolean {
  return course.deliveryMode === 'AI_AGENT_COURSE' && course.proctoringEnabled;
}

function toPolicy(course: CourseRow): ProctoringPolicy {
  return {
    courseId: course.id,
    mentorCourseId: course.agentConfig?.mentorCourseId ?? null,
    enabled: isGuardedCourse(course),
    // A hand-edited row must not turn the guard into "never trips" or "trips on the first blink".
    maxWarnings: Math.min(10, Math.max(1, course.proctoringMaxWarnings || 3)),
  };
}

/** Accepts a catalog course id or the id of its mentor course. null = no such course. */
export async function resolveProctoringPolicy(anyCourseId: string): Promise<ProctoringPolicy | null> {
  const direct = await prisma.course.findUnique({ where: { id: anyCourseId }, select: COURSE_SELECT });
  if (direct) return toPolicy(direct);
  return proctoringPolicyForMentorCourse(anyCourseId);
}

/** Policy of the catalog course behind a mentor course; null for ordinary teacher-made mentor courses. */
export async function proctoringPolicyForMentorCourse(mentorCourseId: string): Promise<ProctoringPolicy | null> {
  const config = await prisma.courseAgentConfig.findFirst({
    where: { mentorCourseId },
    select: { course: { select: COURSE_SELECT } },
  });
  return config ? toPolicy(config.course) : null;
}
