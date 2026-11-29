/**
 * Personal courses - spending one unit of the learner's DAILY AI allowance around a model call.
 * Exports: UnitKind, refundUsage, withDailyUnit.
 *
 * consumeUsage() (courseMentorAgent/usageLimits.ts) checks the daily caps and the monthly 35 GEL budget BEFORE any model is called and
 * takes one unit. If the work then fails, the unit is given back - but only when nothing was BILLED: a provider response that reached
 * us (even an unusable one, which callTextModel retries) is booked in the token ledger, and a failure loop that spends provider
 * tokens must keep costing units, otherwise "make it fail on purpose" would be free and endless. "Billed" is read from the ledger
 * itself (rows written for this learner during the call; a parallel call of the same learner can only make the check stricter).
 * The UTC day is captured BEFORE the unit is taken, so a call that runs past midnight refunds the day it was charged to.
 */
import { prisma } from '../../lib/prisma';
import { consumeUsage, utcDay } from '../courseMentorAgent/usageLimits';

export type UnitKind = 'aiCalls' | 'messages' | 'escalations';

/** Gives a daily unit back (best effort). `day` is the UTC day it was taken on. */
export async function refundUsage(userId: string, kind: UnitKind, day: string = utcDay()): Promise<void> {
  try {
    await prisma.mentorUsageDay.updateMany({ where: { studentId: userId, day, [kind]: { gt: 0 } }, data: { [kind]: { decrement: 1 } } });
  } catch (err) {
    console.error('[personalCourses/dailyUnit] could not refund the daily unit:', err instanceof Error ? err.message : err);
  }
}

/** Takes one daily unit, runs `work`, and gives the unit back if `work` failed without any provider tokens having been billed. */
export async function withDailyUnit<T>(userId: string, kind: 'aiCalls' | 'messages', work: () => Promise<T>): Promise<T> {
  const day = utcDay();
  await consumeUsage(userId, kind);
  const billedBefore = await prisma.mentorAiUsage.count({ where: { userId } });
  try {
    return await work();
  } catch (err) {
    if ((await prisma.mentorAiUsage.count({ where: { userId } })) === billedBefore) await refundUsage(userId, kind, day);
    throw err;
  }
}
