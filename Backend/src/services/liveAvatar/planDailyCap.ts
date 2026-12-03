/**
 * Live avatar / voice - the daily budget that follows the learner's pass.
 * Exports: activePassKind, dailyCostCapMicroFor, videoLimitSecondsFor.
 *
 * Speech (TTS / STT) and the live avatar share ONE daily money cap per user (usageLedger.ts). Without a learning pass that cap stays what
 * config/languageTeacher/limits.ts says (admins, the language-teacher closed test). A learner with a running pass gets the budget of the pass
 * (config/learningPassCatalog.ts): 0.60 GEL a day on the 7-day pass (and only a minute of avatar video), 1.20 GEL a day on the monthly pass.
 * The monthly 35 GEL mentor ledger (config/aiCostBudget.ts) is a separate, additional ceiling.
 * These are async because they read learning_passes; callers resolve them BEFORE opening a transaction (no extra pool connection inside one).
 */
import { prisma } from '../../lib/prisma';
import { LANGUAGE_TEACHER_LIMITS } from '../../config/languageTeacher';
import { USD_TO_GEL } from '../../config/aiCostBudget';
import { LearningPassKindKey, PASS_VOICE_DAILY_BUDGET_GEL, PAYG_DAILY_VIDEO_SECONDS } from '../../config/learningPassCatalog';
import { usdToMicro } from './usageCost';

/** The strongest running pass of the user (monthly beats 7-day), or null. */
export async function activePassKind(userId: string, now: Date = new Date()): Promise<LearningPassKindKey | null> {
  const passes = await prisma.learningPass.findMany({ where: { userId, endsAt: { gt: now } }, select: { kind: true } });
  if (passes.some((p) => p.kind === 'MONTHLY_30_DAY')) return 'MONTHLY_30_DAY';
  return passes.some((p) => p.kind === 'PAYG_7_DAY') ? 'PAYG_7_DAY' : null;
}

/** Today's combined speech + avatar cost ceiling for this user, in micro-USD. */
export async function dailyCostCapMicroFor(userId: string, now: Date = new Date()): Promise<number> {
  const kind = await activePassKind(userId, now);
  if (!kind) return usdToMicro(LANGUAGE_TEACHER_LIMITS.maxDailyCostUsdPerUser);
  return usdToMicro(PASS_VOICE_DAILY_BUDGET_GEL[kind] / USD_TO_GEL);
}

/** Live avatar video seconds per day: the platform default, or a minute on the 7-day pass. */
export async function videoLimitSecondsFor(userId: string, now: Date = new Date()): Promise<number> {
  const standard = LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes * 60;
  return (await activePassKind(userId, now)) === 'PAYG_7_DAY' ? Math.min(standard, PAYG_DAILY_VIDEO_SECONDS) : standard;
}
