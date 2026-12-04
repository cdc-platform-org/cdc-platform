/**
 * AI Course Mentor pricing and limits.
 * Exports: MENTOR_PASS_TIERS, MentorPassTier, MENTOR_PASS_PRICE_MINOR, MENTOR_PASS_DAYS, MENTOR_PASS_NOTE, mentorPassGrantKey,
 * isMentorPassTier, MENTOR_TIER_LIMITS, TierLimits, FREE_TEACHER_LIMITS, MENTOR_PASS_PROMO_TARGET, COURSE_MENTOR_* (legacy names).
 *
 * Model (owner decision 2026-12-04): a private teacher / self-learner uses the tool for free; every STUDENT buys their own
 * 30-day pass, no auto-charge (renewal reminders by email + in-site notification, seats/passReminders.ts):
 *   BASIC  7 GEL  — lessons, quizzes, the class's shared practice/homework sets, 20 AI-graded open answers a month, 3 trial chat
 *                   messages a day (gpt-4o-mini). Our AI cost stays under ~1 GEL.
 *   MENTOR 19 GEL — the AI mentor chat (gpt-4o-mini, gpt-4o when stuck), personal tasks, AI grading, end-of-lesson evaluation.
 *                   AI cost capped at 11 GEL a month (owner decision 2026-12-04), so even the heaviest learner leaves a margin.
 * A teacher who has the 'course-mentor' tool (admin, AccessGrant, e.g. a school or a time-limited pilot) serves the whole class at the
 * MENTOR limits without student passes. Free teachers get FREE_TEACHER_LIMITS (planning and OCR cost us money).
 * Cost estimate per action (Azure list prices, config/aiCostBudget.ts): chat turn ~0.005 GEL, gpt-4o turn ~0.05, grading ~0.02,
 * evaluation ~0.06 -> typical MENTOR learner ~5 GEL/month, very active ~17 GEL before the cap.
 */
export const MENTOR_PASS_TIERS = ['BASIC', 'MENTOR'] as const;
export type MentorPassTier = typeof MENTOR_PASS_TIERS[number];
export const isMentorPassTier = (value: string): value is MentorPassTier => (MENTOR_PASS_TIERS as readonly string[]).includes(value);

export const MENTOR_PASS_PRICE_MINOR: Record<MentorPassTier, number> = { BASIC: 700, MENTOR: 1900 };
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
  BASIC: { daily: { messages: 3, aiCalls: 10, escalations: 0 }, monthlyCapGel: 1.5, aiGradesPerMonth: 20 },
  MENTOR: { daily: { messages: 40, aiCalls: 20, escalations: 3 }, monthlyCapGel: 11, aiGradesPerMonth: null },
};

/** A teacher without the 'course-mentor' tool: free, within these limits. */
export const FREE_TEACHER_LIMITS = {
  courses: 3,
  /** Pages transcribed by the OCR model across all of this teacher's documents (~0.03 GEL a page). */
  ocrPages: 100,
  /** Planner runs in total (each ~1-3 GEL on gpt-4o): about 5 per course. */
  planRuns: 15,
} as const;

// Names kept for older imports (README, cost notes).
export const COURSE_MENTOR_SEAT_PRICE_MINOR = MENTOR_PASS_PRICE_MINOR.MENTOR;
export const COURSE_MENTOR_PERSONAL_PRICE_MINOR = MENTOR_PASS_PRICE_MINOR.MENTOR;
export const COURSE_MENTOR_PERIOD_DAYS = MENTOR_PASS_DAYS;
