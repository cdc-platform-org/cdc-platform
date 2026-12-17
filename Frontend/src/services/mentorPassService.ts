/**
 * AI Course Mentor — a student's own 30-day pass (BASIC / MENTOR) and the free teacher plan.
 * Backend: routes/courseMentorLearn.ts GET /pass, routes/payments/mentorPassCheckout.ts, routes/courseMentor.ts GET /quota.
 * Course and lesson calls stay in courseMentorService.ts.
 */
import apiClient from './apiClient';

export type MentorPassTier = 'BASIC' | 'MENTOR';
/** FREE_GROUP = one of the teacher's 2 free groups: BASIC without a pass (Backend seats/freeGroupSeat.ts). */
export type SeatSource = 'AGENT_COURSE' | 'ADMIN' | 'TEACHER' | 'PASS' | 'FREE_GROUP';

/** The student's seat in one course (StudentCourse.seat): null = no pass yet. */
export interface MentorSeat {
  tier: MentorPassTier;
  source: SeatSource;
  expiresAt: string | null;
}

export interface MentorPassInfo {
  passes: { tier: MentorPassTier; expiresAt: string }[];
  prices: Record<MentorPassTier, number>;
  days: number;
  basic: { chatPerDay: number; aiGradesPerMonth: number };
}

export interface TeacherQuota {
  unlimited: boolean;
  courses: { used: number; limit: number };
  ocrPages: { used: number; limit: number };
  planRuns: { used: number; limit: number };
  /** What one learner pays for the Mentor pass per 30 days (minor units). */
  learnerPriceMinor: number;
  /** Students a grant-covered class may seat without passes (null = no cohort limit). */
  cohortLimit: number | null;
  /** The teacher's first `groups` groups seat up to `maxStudents` students each at `tier` (BASIC) without a pass. */
  freeGroups: { groups: number; maxStudents: number; tier: string };
}

export async function getMentorPass(): Promise<MentorPassInfo> {
  return (await apiClient.get<MentorPassInfo>('/course-mentor/learn/pass')).data;
}

/** redirectUrl null = granted at once (a 100% promo / gift card): reload the course. */
export async function checkoutMentorPass(tier: MentorPassTier, lang: string, promoCode?: string): Promise<{ paymentId?: string; redirectUrl: string | null }> {
  return (await apiClient.post<{ paymentId?: string; redirectUrl: string | null }>(`/payments/checkout/mentor-pass/${tier}`, { lang, ...(promoCode ? { promoCode } : {}) })).data;
}

export async function getTeacherQuota(): Promise<TeacherQuota> {
  return (await apiClient.get<{ quota: TeacherQuota }>('/course-mentor/quota')).data.quota;
}

export const formatGel = (minor: number): string => `${(minor / 100).toFixed(minor % 100 ? 2 : 0)} ₾`;

/** Server error codes of the pass / free-plan rules that have their own translated text (courseMentor.json "codes"). */
const CODED_ERRORS = new Set(['PASS_REQUIRED', 'BASIC_CHAT_LIMIT', 'BASIC_PRACTICE_DONE', 'BASIC_REGRADE', 'MONTHLY_AI_BUDGET', 'DAILY_LIMIT', 'FREE_LIMIT_COURSES', 'FREE_LIMIT_PLANS', 'GROUP_FULL', 'MENTOR_ONLY', 'FREE_GROUP_BUDGET', 'FREE_GROUP_VERIFY_EMAIL']);

/** "codes.<CODE>" for a known pass / limit error, else null (the caller then shows the server's own message). */
export function mentorErrorKey(err: unknown): string | null {
  const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code;
  return code && CODED_ERRORS.has(code) ? `codes.${code}` : null;
}
