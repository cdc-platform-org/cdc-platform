/**
 * AI-tool credits: the price list. 1 credit ~ 1 tetri of provider cost.
 * Exports: MONTHLY_CREDITS, TOPUP_PACKS, findTopupPack, TOOL_CREDIT_COSTS, creditCostOf, CreditActionKey.
 *
 * Plan (owner master plan, 2026-12-03; replaces the earlier 16-credits-a-day design):
 *   - Every paid 29 GEL / 30-day AI tool pass period carries MONTHLY_CREDITS = 80 credits for that period only.
 *     Nothing rolls over: when the period ends its unused credits are gone and the next paid period starts at 80.
 *     80 credits ~ at most 0.80 GEL of provider cost per 29 GEL period.
 *   - Top-up packs are one-time purchases on top of the period. Their credits never expire and are spent only
 *     after the period's allowance. A new pack (for example +50 credits) is one more line in TOPUP_PACKS.
 *     The current packs keep 15 credits per GEL (~85% margin at 1 tetri of cost per credit).
 * The costs below are ESTIMATES of the provider cost per action in tetri (Azure list prices); re-measure from
 * the AI cost ledgers before changing a number. The mentor's own ledger (courseMentorAgent/aiCostLedger.ts)
 * stays the source of truth for the monthly cost cap.
 * Where credits are charged: services/aiCredits/creditService.ts (spendCredits), called by the
 * digital-tool access middleware and the course mentor.
 */

export const MONTHLY_CREDITS = 80;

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
  'cnc-dxf.vector': 1, // "generate": server-side vectorisation
  'cnc-dxf.ai-portrait': 5, // "generate-ai": portrait stencil with a vision model
  'cnc-dxf.ai-sketch': 5, // "sketch-ai": a stencil drawn from a text description (same image model and price)
  // Audio & Karaoke Studio (the studio itself is free; only these two server-side AI actions cost credits).
  // PROVISIONAL, owner to confirm: GPU seconds for one song on the stem worker (about 1-2 min on a T4) and one
  // Whisper / Speech transcription of a song of up to 10 min, both a few tetri to ~20 tetri of provider cost.
  'audio-studio.stems': 12, // AI stem separation of one song (6 stems)
  'audio-studio.lyrics': 8, // AI transcription with word times for auto-sync of lyrics
} as const;

export type CreditActionKey = keyof typeof TOOL_CREDIT_COSTS;

export function creditCostOf(action: CreditActionKey): number {
  return TOOL_CREDIT_COSTS[action];
}

export function isCreditAction(value: string): value is CreditActionKey {
  return Object.prototype.hasOwnProperty.call(TOOL_CREDIT_COSTS, value);
}
