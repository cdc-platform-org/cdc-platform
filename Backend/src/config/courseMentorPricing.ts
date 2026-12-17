/**
 * AI Course Mentor pricing and limits.
 * Exports: MENTOR_PASS_TIERS, MentorPassTier, MENTOR_PASS_PRICE_MINOR, MENTOR_PASS_DAYS, MENTOR_PASS_NOTE, mentorPassGrantKey,
 * isMentorPassTier, MENTOR_TIER_LIMITS, TierLimits, FREE_TEACHER_LIMITS, MENTOR_GROUP_MAX_STUDENTS, FREE_GROUP_SEAT, TEACHER_COHORT_MAX_STUDENTS,
 * MENTOR_PASS_PROMO_TARGET, COURSE_MENTOR_* (legacy names).
 *
 * Model (owner decision 2026-12-04, prices revised 2026-12-15 for an 80% gross margin): a teacher uses the tool for free within
 * FREE_TEACHER_LIMITS; every STUDENT buys their own 30-day pass, no auto-charge (renewal reminders by email + in-site notification,
 * seats/passReminders.ts). The rule behind every number: AI cost cap <= 0.17 x price (the other 0.03 is the ~3% card fee), so the
 * margin holds even for a learner who hits the cap every month:
 *   BASIC  7 GEL  — lessons, quizzes, the class's shared practice/homework sets, 20 AI-graded open answers a month, 3 trial chat
 *                   messages a day (gpt-4o-mini). AI cost capped at 1.2 GEL a month (0.17 x 7).
 *   MENTOR 29 GEL — the AI mentor chat (gpt-4o-mini, gpt-4o when stuck), personal tasks, AI grading, end-of-lesson evaluation.
 *                   AI cost capped at 4.9 GEL a month (0.17 x 29); a typical learner (~16 lessons) costs ~4.2 GEL.
 * A teacher who has the 'course-mentor' tool (admin, AccessGrant, e.g. a school or a time-limited pilot) serves the whole class at the
 * MENTOR limits without student passes, up to TEACHER_COHORT_MAX_STUDENTS students (an admin grant has no payer behind the class).
 * Free teachers get FREE_TEACHER_LIMITS (planning and OCR cost us money).
 * Cost estimate per action (Azure list prices, config/aiCostBudget.ts): chat turn ~0.003 GEL, gpt-4o turn ~0.04, grading ~0.02,
 * evaluation ~0.03, lesson test ~0.15 -> typical MENTOR learner ~4 GEL/month, very active ~10 GEL (stopped by the cap).
 */
export const MENTOR_PASS_TIERS = ['BASIC', 'MENTOR'] as const;
export type MentorPassTier = typeof MENTOR_PASS_TIERS[number];
export const isMentorPassTier = (value: string): value is MentorPassTier => (MENTOR_PASS_TIERS as readonly string[]).includes(value);

export const MENTOR_PASS_PRICE_MINOR: Record<MentorPassTier, number> = { BASIC: 700, MENTOR: 2900 };
export const MENTOR_PASS_DAYS = 30;
/** AccessGrant.note prefix of a paid (or promo) pass period; the payment id follows. Different from AI_TOOL_PAYMENT_NOTE on purpose:
 * a mentor pass must never count as the 29 GEL AI tools pass (that one carries AI credits, services/aiCredits/creditService.ts). */
export const MENTOR_PASS_NOTE = 'MENTOR_STUDENT_PASS:';
/** AccessGrant.resourceId (resourceType DIGITAL_TOOL) of each tier's pass. */
export const mentorPassGrantKey = (tier: MentorPassTier): string => `mentor-pass-${tier.toLowerCase()}`;
/** Promo-code target id (couponService AI_TOOL target) of each tier, e.g. a 100% "free test" code. */
export const MENTOR_PASS_PROMO_TARGET = (tier: MentorPassTier): string => `mentor-pass:${tier}`;

export interface TierLimits {
  daily: { messages: number; aiCalls: number; escalations: number };
  /** AI cost ceiling per learner per calendar month (aiCostLedger.ts). */
  monthlyCapGel: number;
  /** BASIC only: open answers graded by AI per calendar month; the rest wait for the teacher. null = no separate cap. */
  aiGradesPerMonth: number | null;
}

export const MENTOR_TIER_LIMITS: Record<MentorPassTier, TierLimits> = {
  // messages = trial chat turns; aiCalls = shared-set generation + AI grading (the monthly grade cap is the real bound).
  BASIC: { daily: { messages: 3, aiCalls: 10, escalations: 0 }, monthlyCapGel: 1.2, aiGradesPerMonth: 20 },
  MENTOR: { daily: { messages: 40, aiCalls: 20, escalations: 3 }, monthlyCapGel: 4.9, aiGradesPerMonth: null },
};

/** A teacher without the 'course-mentor' tool: free, within these limits. */
export const FREE_TEACHER_LIMITS = {
  courses: 2,
  /** Pages transcribed by the OCR model across all of this teacher's documents (~0.03 GEL a page). */
  ocrPages: 50,
  /** Planner runs in total (each ~1-3 GEL on gpt-4o): about 5 per course. */
  planRuns: 6,
} as const;

/** Whole number from an environment variable, else the default (a typo must never lift the cap: 1..500 only). */
function limitFromEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= 1 && n <= 500 ? n : fallback;
}

/**
 * Hard cap of active students in ONE teacher-led group (a MentorCourse with a join code), enforced atomically on join
 * (seats/groupCapacity.ts, error 409 GROUP_FULL). Two values so the free and the paid groups can be tuned apart, e.g. free 15 / paid 30:
 * a group is 'free' while it is among the teacher's first FREE_TEACHER_LIMITS.courses groups, 'paid' after that. Override without a
 * code change: MENTOR_FREE_GROUP_MAX_STUDENTS / MENTOR_PAID_GROUP_MAX_STUDENTS. Unit economics behind 30: docs/MENTOR_GROUP_UNIT_ECONOMICS.md.
 */
export const MENTOR_GROUP_MAX_STUDENTS = {
  free: limitFromEnv('MENTOR_FREE_GROUP_MAX_STUDENTS', 30),
  paid: limitFromEnv('MENTOR_PAID_GROUP_MAX_STUDENTS', 30),
} as const;

/**
 * Owner decision 2026-12-17 (docs/MENTOR_GROUP_UNIT_ECONOMICS.md): the students of a teacher's FREE groups (the first
 * FREE_TEACHER_LIMITS.courses groups) learn at BASIC without a pass of their own (seat source FREE_GROUP, seats/freeGroupSeat.ts);
 * a student may still buy the MENTOR pass, which then wins. Abuse bound: the student's e-mail must be verified, and all free
 * groups of one teacher share one AI budget a calendar month (each student counted up to the BASIC ceiling). Expected cost
 * ~27 GEL a month for 60 students; env MENTOR_FREE_GROUPS_AI_CAP_GEL overrides the shared budget.
 */
export const FREE_GROUP_SEAT = {
  tier: 'BASIC' as MentorPassTier,
  teacherMonthlyAiCapGel: limitFromEnv('MENTOR_FREE_GROUPS_AI_CAP_GEL', 30),
  requireVerifiedEmail: true,
} as const;

/** Students a grant-covered class (nobody pays per student) may seat; kept under its old name for older imports. */
export const TEACHER_COHORT_MAX_STUDENTS = MENTOR_GROUP_MAX_STUDENTS.paid;

// Names kept for older imports (README, cost notes).
export const COURSE_MENTOR_SEAT_PRICE_MINOR = MENTOR_PASS_PRICE_MINOR.MENTOR;
export const COURSE_MENTOR_PERIOD_DAYS = MENTOR_PASS_DAYS;
