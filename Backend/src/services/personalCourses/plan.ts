/**
 * Personal courses - what the learner's trial / pass allows ("how many courses can I learn at once?").
 * Exports: PersonalTier, PlanBasis, PersonalPlan, resolvePersonalPlan, upgradeOffers.
 *
 * Derived from learning_passes and learning_trials (PR "funnel") every time it is needed; nothing is written when a
 * trial or pass ends, so no course, lesson or chat is ever lost - it just stops being learnable:
 *   MONTHLY (30-day pass)            - FOCUS_NOW + ACTIVE (parallel) + BACKLOG courses;
 *   SINGLE  (7-day pass or the trial)- ONE course being learned (FOCUS_NOW); further ideas are syllabus previews in BACKLOG;
 *   NONE                             - no access: courses stay readable as syllabi, nothing new can be built or learned.
 * The strongest basis wins (monthly pass > 7-day pass > trial). Prices come from config/learningPassPricing.ts.
 */
import { prisma } from '../../lib/prisma';
import { LEARNING_PASS_PRICES_GEL } from '../../config/learningPassPricing';

export type PersonalTier = 'MONTHLY' | 'SINGLE' | 'NONE';
export type PlanBasis = 'MONTHLY_PASS' | 'PAYG_PASS' | 'TRIAL';

export interface PersonalPlan {
  tier: PersonalTier;
  basis: PlanBasis | null;
  /** When the current basis ends (null = no access). */
  endsAt: Date | null;
}

export async function resolvePersonalPlan(userId: string, now = new Date()): Promise<PersonalPlan> {
  // No `startsAt <= now` here: startsAt is stamped by the database clock, `now` by this server's, so a pass bought a moment
  // ago could look "not started" for a second. Passes start when they are bought; only the end matters.
  const passes = await prisma.learningPass.findMany({
    where: { userId, endsAt: { gt: now } },
    orderBy: { endsAt: 'desc' },
    select: { kind: true, endsAt: true },
  });
  const monthly = passes.find((p) => p.kind === 'MONTHLY_30_DAY');
  if (monthly) return { tier: 'MONTHLY', basis: 'MONTHLY_PASS', endsAt: monthly.endsAt };
  const payg = passes.find((p) => p.kind === 'PAYG_7_DAY');
  if (payg) return { tier: 'SINGLE', basis: 'PAYG_PASS', endsAt: payg.endsAt };
  const trial = await prisma.learningTrial.findUnique({ where: { userId }, select: { endsAt: true } });
  if (trial && trial.endsAt > now) return { tier: 'SINGLE', basis: 'TRIAL', endsAt: trial.endsAt };
  return { tier: 'NONE', basis: null, endsAt: null };
}

/** What Aia may offer when the single slot is busy or a feature needs the monthly pass. Prices are display only. */
export function upgradeOffers() {
  return {
    monthlyGel: LEARNING_PASS_PRICES_GEL.monthly30,
    weeklyGel: LEARNING_PASS_PRICES_GEL.payg7,
    options: ['FINISH_CURRENT', 'SWAP_FOCUS', 'UPGRADE_MONTHLY'] as const,
  };
}
