/**
 * AI-tool credits: who is metered, the day's balance, spending and giving back.
 * Exports: CreditLimitError, CreditStatus, hasPaidToolPass, hasPaidPassFor, getCreditStatus, spendCredits, spendCreditsIfMetered, refundCredits.
 *
 * Every holder of a PAID 29 GEL AI-tool pass gets DAILY_CREDITS a day (calendar day in Tbilisi, see creditClock.ts).
 * A spend uses the day's allowance first and the wallet (bought top-ups, never expire) for the rest. It is
 * all-or-nothing and serialised per user with a row lock, so two parallel requests can never spend the same credit.
 * Admins, course-included access, admin grants and trials are NOT metered here (they have their own limits).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AI_TOOL_PAYMENT_NOTE } from '../../config/aiToolSubscriptions';
import { DAILY_CREDITS, creditCostOf, type CreditActionKey } from './creditCosts';
import { creditDayKey, creditResetAt, secondsUntilCreditReset } from './creditClock';

export class CreditLimitError extends Error {
  readonly status = 429;
  readonly code = 'CREDITS_EXHAUSTED';
  constructor(readonly needed: number, readonly available: number, readonly resetsInSeconds: number, readonly resetsAt: Date) {
    super('The daily AI credit limit is used up.');
    this.name = 'CreditLimitError';
  }
}

export interface CreditStatus {
  metered: boolean;
  dailyLimit: number;
  dailyUsed: number;
  dailyLeft: number;
  topupBalance: number;
  totalAvailable: number;
  dayKey: string;
  resetsInSeconds: number;
  resetsAt: string;
}

type Client = Prisma.TransactionClient | typeof prisma;

/** An active, paid 30-day AI tool purchase (an admin grant or course access does not count). */
export async function hasPaidToolPass(userId: string, now = new Date(), client: Client = prisma): Promise<boolean> {
  const grant = await client.accessGrant.findFirst({
    where: { userId, resourceType: 'DIGITAL_TOOL', revokedAt: null, startsAt: { lte: now }, expiresAt: { gt: now }, note: { startsWith: AI_TOOL_PAYMENT_NOTE } },
    select: { id: true },
  });
  return !!grant;
}

/** An active paid 30-day purchase of THIS tool's pass (Educator VIP or any other product for the tool is not it). */
export async function hasPaidPassFor(userId: string, toolKey: string, now = new Date(), client: Client = prisma): Promise<boolean> {
  const grant = await client.accessGrant.findFirst({
    where: { userId, resourceType: 'DIGITAL_TOOL', resourceId: toolKey, revokedAt: null, startsAt: { lte: now }, expiresAt: { gt: now }, note: { startsWith: AI_TOOL_PAYMENT_NOTE } },
    select: { id: true },
  });
  return !!grant;
}

async function dailyUsed(client: Client, userId: string, dayKey: string): Promise<number> {
  const sum = await client.aiCreditLedger.aggregate({ _sum: { fromDaily: true }, where: { userId, dayKey } });
  return Math.max(0, sum._sum.fromDaily ?? 0);
}

export async function getCreditStatus(userId: string, now = new Date(), client: Client = prisma): Promise<CreditStatus> {
  const dayKey = creditDayKey(now);
  const [used, wallet, metered] = await Promise.all([
    dailyUsed(client, userId, dayKey),
    client.aiCreditWallet.findUnique({ where: { userId }, select: { topupBalance: true } }),
    hasPaidToolPass(userId, now, client),
  ]);
  const dailyLeft = Math.max(0, DAILY_CREDITS - used);
  const topupBalance = wallet?.topupBalance ?? 0;
  return {
    metered,
    dailyLimit: DAILY_CREDITS,
    dailyUsed: Math.min(used, DAILY_CREDITS),
    dailyLeft,
    topupBalance,
    totalAvailable: dailyLeft + topupBalance,
    dayKey,
    resetsInSeconds: secondsUntilCreditReset(now),
    resetsAt: creditResetAt(now).toISOString(),
  };
}

export interface CreditSpend {
  ledgerId: string;
  credits: number;
  fromDaily: number;
  fromTopup: number;
}

/** Spends the action's credits (all or nothing). Returns null for a free action. Throws CreditLimitError when short. */
export async function spendCredits(userId: string, action: CreditActionKey, toolKey: string | null = null, now = new Date()): Promise<CreditSpend | null> {
  const cost = creditCostOf(action);
  if (cost <= 0) return null;
  const dayKey = creditDayKey(now);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
    const used = await dailyUsed(tx, userId, dayKey);
    const dailyLeft = Math.max(0, DAILY_CREDITS - used);
    const fromDaily = Math.min(dailyLeft, cost);
    const fromTopup = cost - fromDaily;
    const wallet = await tx.aiCreditWallet.upsert({ where: { userId }, update: {}, create: { userId } });
    if (wallet.topupBalance < fromTopup) {
      throw new CreditLimitError(cost, dailyLeft + wallet.topupBalance, secondsUntilCreditReset(now), creditResetAt(now));
    }
    if (fromTopup > 0) await tx.aiCreditWallet.update({ where: { userId }, data: { topupBalance: { decrement: fromTopup } } });
    const row = await tx.aiCreditLedger.create({
      data: { userId, kind: 'SPEND', toolKey, action, credits: cost, fromDaily, fromTopup, dayKey },
    });
    return { ledgerId: row.id, credits: cost, fromDaily, fromTopup };
  });
}

/** Like spendCredits, but only for holders of a paid pass: everyone else is not metered here (returns null). */
export async function spendCreditsIfMetered(userId: string, action: CreditActionKey, toolKey: string | null = null, now = new Date()): Promise<CreditSpend | null> {
  if (creditCostOf(action) <= 0) return null;
  if (!(await hasPaidToolPass(userId, now))) return null;
  // The team is never metered, whatever it holds.
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, adminRole: true } });
  if (!user || user.adminRole || user.role === 'SuperAdmin') return null;
  return spendCredits(userId, action, toolKey, now);
}

/** Gives a spend back (the AI call failed before producing anything). Idempotent: false if already refunded. */
export async function refundCredits(ledgerId: string): Promise<boolean> {
  try {
    return await prisma.$transaction(async (tx) => {
      const spend = await tx.aiCreditLedger.findUnique({ where: { id: ledgerId } });
      if (!spend || spend.kind !== 'SPEND') return false;
      await tx.aiCreditLedger.create({
        data: { userId: spend.userId, kind: 'REFUND', toolKey: spend.toolKey, action: spend.action, credits: spend.credits, fromDaily: -spend.fromDaily, fromTopup: -spend.fromTopup, dayKey: spend.dayKey, refId: spend.id },
      });
      if (spend.fromTopup > 0) {
        await tx.aiCreditWallet.upsert({ where: { userId: spend.userId }, update: { topupBalance: { increment: spend.fromTopup } }, create: { userId: spend.userId, topupBalance: spend.fromTopup } });
      }
      return true;
    });
  } catch (err) {
    // The unique (kind, refId) index: this spend was already given back.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
    throw err;
  }
}
