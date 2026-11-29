// What an action costs in AI credits, as shown on buttons. Mirror of TOOL_CREDIT_COSTS in
// Backend/src/services/aiCredits/creditCosts.ts - the server charges the real amount, this only drives labels.
// 1 credit ~ 1 tetri of provider cost; the 29 GEL pass gives 16 credits a day.

export const DAILY_CREDITS = 16;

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
} as const;

export type CreditAction = keyof typeof CREDIT_COSTS;

/** Splits a countdown in seconds into whole hours and minutes (never shows 0 h 0 min while time is left). */
export function splitCountdown(seconds: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.ceil(seconds / 60));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}
