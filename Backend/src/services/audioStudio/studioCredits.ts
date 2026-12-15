/**
 * Credits for the Audio & Karaoke Studio's two server-side AI actions (stem separation, lyrics transcription). The studio
 * itself is free and runs in the browser; only these cost credits, and they are charged to anyone who has credits (a paid tool
 * pass's monthly allowance or bought top-ups) - not only to pass holders, so a top-up alone is enough. The team (admins,
 * SuperAdmin) is never charged. Spending is all-or-nothing and refunds are idempotent (aiCredits/creditService.ts).
 * Not here: prices (aiCredits/creditCosts.ts), the routes that call these (routes/audioStudio.ts).
 */
import { prisma } from '../../lib/prisma';
import { CreditLimitError, getCreditStatus, refundCredits, spendCredits, type CreditSpend } from '../aiCredits/creditService';
import { creditCostOf } from '../aiCredits/creditCosts';

export type StudioAction = 'audio-studio.stems' | 'audio-studio.lyrics';

export const STUDIO_TOOL_KEY = 'audio-studio';

export async function isTeamMember(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, adminRole: true } });
  return !!user && (!!user.adminRole || user.role === 'SuperAdmin');
}

/** Spends the action's credits. Null for the team (never charged). Throws CreditLimitError when the user has too few. */
export async function spendForStudio(userId: string, action: StudioAction): Promise<CreditSpend | null> {
  if (await isTeamMember(userId)) return null;
  return spendCredits(userId, action, STUDIO_TOOL_KEY);
}

/** Gives a spend back after a failure; never throws (a failed refund is logged and found again in the ledger). */
export async function giveBack(spent: { ledgerId: string } | null | undefined, why: string): Promise<boolean> {
  if (!spent) return false;
  try {
    return await refundCredits(spent.ledgerId);
  } catch (err) {
    console.error(`[audio-studio] refund failed (${why}):`, err);
    return false;
  }
}

/**
 * Makes sure a failed job's credits are back (the ledger id inside a job token; null for the team, which paid nothing).
 * True when they are back - given back now or on an earlier call - false only when the refund itself errored.
 */
export async function creditsAreBack(ledgerId: string | null, why: string): Promise<boolean> {
  if (!ledgerId) return true;
  try {
    await refundCredits(ledgerId);
    return true;
  } catch (err) {
    console.error(`[audio-studio] refund failed (${why}):`, err);
    return false;
  }
}

export interface StudioBalance {
  /** The team is never charged. */
  free: boolean;
  totalAvailable: number;
}

export async function studioBalance(userId: string): Promise<StudioBalance> {
  if (await isTeamMember(userId)) return { free: true, totalAvailable: 0 };
  const status = await getCreditStatus(userId);
  return { free: false, totalAvailable: status.totalAvailable };
}

export const studioCost = (action: StudioAction) => creditCostOf(action);

export { CreditLimitError };
