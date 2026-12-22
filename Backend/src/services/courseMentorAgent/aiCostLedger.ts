/**
 * Course Mentor Agent - token / cost ledger and the monthly AI budget of one learner.
 * Exports: MentorMeter, TokenUsage, recordMentorAiUsage, monthStartUtc, monthlyCostMicroUsd, mentorBudgetStatus, assertWithinMonthlyBudget.
 *
 * Every metered AI call writes one row to mentor_ai_usage (real token counts from the provider; an estimate from the text length when the
 * provider reports none) priced at config/aiCostBudget.ts. assertWithinMonthlyBudget() refuses a new call once the learner's AI cost this
 * calendar month (UTC) reached MENTOR_MONTHLY_AI_CAP_GEL, so a single heavy or abusive account can never cost more than the cap.
 * Writing the ledger is best effort (a failure is logged, the learner still gets the answer); the check fails CLOSED only on a real total.
 */
import { prisma } from '../../lib/prisma';
import { MENTOR_MONTHLY_AI_CAP_GEL, MENTOR_MONTHLY_AI_CAP_MICRO_USD, ModelPricingTier, USD_TO_GEL, costMicroUsd } from '../../config/aiCostBudget';
import { CourseMentorError } from './types';

export interface MentorMeter {
  userId: string;
  /** CHAT = tutoring turn, TASK = task generation / grading / evaluation. */
  kind: 'CHAT' | 'TASK';
  /**
   * The MentorCourse the call is about. Always set inside courseMentorAgent (companyIsolationGuard.test.ts checks it): it keeps a
   * company's text on Azure (mentorModels.jsonWithModel). Left out by callers that have no mentor course (personalCourses, englishVoice).
   */
  courseId?: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
}

/** Georgian and mixed text average well under 3 characters per token; used only when the provider reports no usage. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 2.5);

export async function recordMentorAiUsage(meter: MentorMeter, tier: ModelPricingTier, model: string, usage: TokenUsage): Promise<void> {
  try {
    await prisma.mentorAiUsage.create({
      data: {
        userId: meter.userId,
        kind: `${meter.kind}_${tier.toUpperCase()}`,
        model: model.slice(0, 80),
        promptTokens: Math.max(0, Math.round(usage.promptTokens)),
        completionTokens: Math.max(0, Math.round(usage.completionTokens)),
        costMicroUsd: costMicroUsd(tier, usage.promptTokens, usage.completionTokens),
      },
    });
  } catch (err) {
    console.error('[courseMentor/aiCostLedger] could not record usage:', err instanceof Error ? err.message : err);
  }
}

export function monthStartUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function monthlyCostMicroUsd(userId: string, now = new Date()): Promise<number> {
  const sum = await prisma.mentorAiUsage.aggregate({ where: { userId, createdAt: { gte: monthStartUtc(now) } }, _sum: { costMicroUsd: true } });
  return sum._sum.costMicroUsd ?? 0;
}

export async function mentorBudgetStatus(userId: string, now = new Date()): Promise<{ usedGel: number; capGel: number; remainingGel: number; exhausted: boolean }> {
  const used = await monthlyCostMicroUsd(userId, now);
  const usedGel = (used / 1_000_000) * USD_TO_GEL;
  return {
    usedGel: Math.round(usedGel * 100) / 100,
    capGel: MENTOR_MONTHLY_AI_CAP_GEL,
    remainingGel: Math.max(0, Math.round((MENTOR_MONTHLY_AI_CAP_GEL - usedGel) * 100) / 100),
    exhausted: used >= MENTOR_MONTHLY_AI_CAP_MICRO_USD,
  };
}

/** capGel: a lower ceiling for this call (a mentor pass tier, config/courseMentorPricing.ts); default MENTOR_MONTHLY_AI_CAP_GEL. */
export async function assertWithinMonthlyBudget(userId: string, now = new Date(), capGel?: number): Promise<void> {
  const capMicroUsd = capGel !== undefined ? Math.round((capGel / USD_TO_GEL) * 1_000_000) : MENTOR_MONTHLY_AI_CAP_MICRO_USD;
  if ((await monthlyCostMicroUsd(userId, now)) >= capMicroUsd) {
    throw new CourseMentorError(429, 'The monthly AI budget of your account is used up. It renews at the start of next month.', 'MONTHLY_AI_BUDGET');
  }
}
