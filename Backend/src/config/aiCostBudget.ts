/**
 * AI cost budget of the personal mentor / AI teacher (funnel: learning passes and the free trial).
 * Exports: USD_TO_GEL, MODEL_PRICING_USD, MENTOR_MONTHLY_AI_CAP_GEL, MENTOR_MONTHLY_AI_CAP_MICRO_USD, costMicroUsd, ModelPricingTier.
 *
 * One learner may cost at most MENTOR_MONTHLY_AI_CAP_GEL (35 GEL, owner decision 2026-11-29) of AI per calendar month; the ledger in
 * services/courseMentorAgent/aiCostLedger.ts adds up the real provider token counts at the list prices below and refuses further AI
 * calls once the month is used up. Prices are hand-entered list prices (like config/languageTeacher/pricing.ts): re-check them against
 * the Azure invoice; the cap is exactly as accurate as these numbers. USD_TO_GEL can be overridden with AI_USD_TO_GEL.
 */
export const USD_TO_GEL = Number(process.env.AI_USD_TO_GEL) > 0 ? Number(process.env.AI_USD_TO_GEL) : 2.7;

export type ModelPricingTier = 'mini' | 'main';

// USD per one million tokens. "mini" = gpt-4o-mini class, "main" = gpt-4o class. $X per 1 000 000 tokens == X micro-USD per token.
export const MODEL_PRICING_USD: Record<ModelPricingTier, { promptPerMillion: number; completionPerMillion: number }> = {
  mini: { promptPerMillion: 0.15, completionPerMillion: 0.6 },
  main: { promptPerMillion: 2.5, completionPerMillion: 10 },
};

export const MENTOR_MONTHLY_AI_CAP_GEL = 35;
export const MENTOR_MONTHLY_AI_CAP_MICRO_USD = Math.round((MENTOR_MONTHLY_AI_CAP_GEL / USD_TO_GEL) * 1_000_000);

export function costMicroUsd(tier: ModelPricingTier, promptTokens: number, completionTokens: number): number {
  const price = MODEL_PRICING_USD[tier];
  return Math.ceil(Math.max(0, promptTokens) * price.promptPerMillion + Math.max(0, completionTokens) * price.completionPerMillion);
}
