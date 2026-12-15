// What an action costs in AI credits, as shown on buttons. Mirror of TOOL_CREDIT_COSTS in
// Backend/src/services/aiCredits/creditCosts.ts - the server charges the real amount, this only drives labels.
// 1 credit ~ 1 tetri of provider cost; every paid 29 GEL / 30-day pass period gives 80 credits (no rollover).

export const MONTHLY_CREDITS = 80;

export const TOPUP_PACKS = [
  { id: 'credits-5', priceGel: 5, credits: 75 },
  { id: 'credits-10', priceGel: 10, credits: 150 },
  { id: 'credits-15', priceGel: 15, credits: 225 },
] as const;

export const CREDIT_COSTS = {
  'mentor.message': 1,
  'mentor.escalation': 3,
  'educator.essay-grade': 6,
  'educator.essay-generate': 5,
  'cnc-dxf.vector': 1,
  'cnc-dxf.ai-portrait': 5,
  'cnc-dxf.ai-sketch': 5,
} as const;

export type CreditAction = keyof typeof CREDIT_COSTS;

/** "14 December" in the reader's language: the day the current pass period ends. */
export function formatCreditDate(iso: string, locale: string | undefined): string {
  return new Date(iso).toLocaleDateString(locale || 'ka', { day: 'numeric', month: 'long' });
}

/** The usage page: allowance, what each action costs, and the one-time top-up packs. */
export const AI_CREDITS_USAGE_PATH = '/dashboard/ai-credits';
