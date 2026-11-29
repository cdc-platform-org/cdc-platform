/**
 * AI-tool credits: the price list. 1 credit ~ 1 tetri of provider cost.
 * Exports: DAILY_CREDITS, TOPUP_PACKS, findTopupPack, TOOL_CREDIT_COSTS, creditCostOf, CreditActionKey.
 *
 * Margin maths (owner decisions 2026-11-29):
 *   - The 29 GEL pass gives DAILY_CREDITS = 16 credits a day, i.e. at most 16 tetri (0.16 GEL) of provider cost
 *     a day = ~4.8 GEL a month = ~83% of 29 GEL left as margin even when every day is used up.
 *   - A top-up sells 15 credits per GEL (5 GEL = 75, 10 GEL = 150, 15 GEL = 225): each credit is paid with
 *     ~6.7 tetri and costs at most 1 tetri, so a top-up keeps ~85% margin.
 * The costs below are ESTIMATES of the provider cost per action in tetri (Azure list prices); re-measure from
 * the AI cost ledgers before changing a number. The mentor's own ledger (courseMentorAgent/aiCostLedger.ts)
 * stays the source of truth for the monthly cost cap.
 * Where credits are charged: services/aiCredits/creditService.ts (spendCredits), called by the
 * digital-tool access middleware and the course mentor.
 */

export const DAILY_CREDITS = 16;

export interface TopupPack {
  id: string;
  priceTetri: number;
  credits: number;
}

export const TOPUP_PACKS: readonly TopupPack[] = [
  { id: 'credits-5', priceTetri: 500, credits: 75 },
  { id: 'credits-10', priceTetri: 1000, credits: 150 },
  { id: 'credits-15', priceTetri: 1500, credits: 225 },
];

export function findTopupPack(id: string): TopupPack | undefined {
  return TOPUP_PACKS.find((pack) => pack.id === id);
}

// action key -> credits. The key is "<tool>.<action>"; a cost of 0 means "never metered" and is
// listed on purpose, so a free action is a decision and not an omission.
export const TOOL_CREDIT_COSTS = {
  // Course AI mentor (credits are spent only on talking to the mentor; lessons and quizzes stay open).
  'mentor.message': 1, // a tutor turn answered by the small model
  'mentor.escalation': 3, // extra for a turn answered by gpt-4o (1 + 3 = 4 credits in total)
  'mentor.opening': 0, // the lesson's opening message: starting a lesson is never blocked
  // Educator Hub.
  'educator.essay-grade': 6, // essay / project evaluation (gpt-4o, long answer)
  'educator.essay-generate': 5, // task sheet + teacher guide + rubric
  // Photo to CNC DXF (step 3 of the 2026-11-29 plan).
  'cnc-dxf.vector': 1, // server-side vectorisation
  'cnc-dxf.ai-portrait': 5, // portrait stencil with a vision model
} as const;

export type CreditActionKey = keyof typeof TOOL_CREDIT_COSTS;

export function creditCostOf(action: CreditActionKey): number {
  return TOOL_CREDIT_COSTS[action];
}

export function isCreditAction(value: string): value is CreditActionKey {
  return Object.prototype.hasOwnProperty.call(TOOL_CREDIT_COSTS, value);
}
