/**
 * AI-tool credits: who is metered, the period's balance, spending and giving back.
 * Exports: CreditLimitError, CreditStatus, hasPaidToolPass, hasPaidPassFor, getCreditStatus, spendCredits, spendCreditsIfMetered, refundCredits.
 *
 * The billing cycle is the paid pass itself: every paid 30-day AI tool period (an AccessGrant whose note starts
 * with AI_TOOL_PAYMENT_NOTE, see payments/aiToolSubscriptionService.ts) carries MONTHLY_CREDITS for its own
 * 30 days. The ledger keys each allowance spend by that grant's id (periodKey), so when the period ends its
 * unused credits are simply never counted again (no rollover), and a renewal (the next grant) starts at 80.
 * Several active periods (two tools bought) each bring their own 80; the one ending soonest is spent first.
 * A spend uses the periods' allowance first and the wallet (bought top-ups, never expire) for the rest. It is
 * all-or-nothing and serialised per user with a row lock, so two parallel requests can never spend the same credit.
 * Admins, course-included access, admin grants and trials are NOT metered here (they have their own limits).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { AI_TOOL_PAYMENT_NOTE } from '../../config/aiToolSubscriptions';
import { MONTHLY_CREDITS, creditCostOf, type CreditActionKey } from './creditCosts';

/** periodKey of ledger rows that touch only the top-up wallet. */
export const TOPUP_PERIOD_KEY = 'topup';

export class CreditLimitError extends Error {
  readonly status = 429;
  readonly code = 'CREDITS_EXHAUSTED';
  constructor(readonly needed: number, readonly available: number, readonly periodEndsAt: Date | null) {
    super("This period's AI credits are used up.");
    this.name = 'CreditLimitError';
  }
}

export interface CreditStatus {
  metered: boolean;
  /** MONTHLY_CREDITS for each active paid period (80 with one pass). */
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyLeft: number;
  topupBalance: number;
  totalAvailable: number;
  /** When the soonest-ending active period ends (its unused credits are then gone); null without a paid period. */
  periodEndsAt: string | null;
  periodEndsInSeconds: number | null;
  /** True when an already-paid next period starts then (a fresh 80). */
  renewsAtPeriodEnd: boolean;
}

type Client = Prisma.TransactionClient | typeof prisma;

const paidPassWhere = (userId: string) => ({ userId, resourceType: 'DIGITAL_TOOL' as const, revokedAt: null, note: { startsWith: AI_TOOL_PAYMENT_NOTE } });

/** An active, paid 30-day AI tool purchase (an admin grant or course access does not count). */
export async function hasPaidToolPass(userId: string, now = new Date(), client: Client = prisma): Promise<boolean> {
  const grant = await client.accessGrant.findFirst({ where: { ...paidPassWhere(userId), startsAt: { lte: now }, expiresAt: { gt: now } }, select: { id: true } });
  return !!grant;
}

/** An active paid 30-day purchase of THIS tool's pass (Educator VIP or any other product for the tool is not it). */
export async function hasPaidPassFor(userId: string, toolKey: string, now = new Date(), client: Client = prisma): Promise<boolean> {
  const grant = await client.accessGrant.findFirst({ where: { ...paidPassWhere(userId), resourceId: toolKey, startsAt: { lte: now }, expiresAt: { gt: now } }, select: { id: true } });
  return !!grant;
}

interface PeriodBalance {
  id: string;
  expiresAt: Date;
  used: number;
  left: number;
}

/** The active paid periods, soonest-ending first, each with what is left of its allowance. */
async function activePeriods(client: Client, userId: string, now: Date): Promise<PeriodBalance[]> {
  const grants = await client.accessGrant.findMany({
    where: { ...paidPassWhere(userId), startsAt: { lte: now }, expiresAt: { gt: now } },
    select: { id: true, expiresAt: true },
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
  });
  if (!grants.length) return [];
  const sums = await client.aiCreditLedger.groupBy({
    by: ['periodKey'],
    where: { userId, periodKey: { in: grants.map((g) => g.id) } },
    _sum: { fromAllowance: true },
  });
  const usedBy = new Map(sums.map((s) => [s.periodKey, Math.max(0, s._sum.fromAllowance ?? 0)]));
  // expiresAt is nullable in the schema, but the query above only returns rows with a future expiresAt.
  return grants.map((g) => {
    const used = Math.min(MONTHLY_CREDITS, usedBy.get(g.id) ?? 0);
    return { id: g.id, expiresAt: g.expiresAt as Date, used, left: MONTHLY_CREDITS - used };
  });
}

export async function getCreditStatus(userId: string, now = new Date(), client: Client = prisma): Promise<CreditStatus> {
  const [periods, wallet] = await Promise.all([
    activePeriods(client, userId, now),
    client.aiCreditWallet.findUnique({ where: { userId }, select: { topupBalance: true } }),
  ]);
  const monthlyLimit = periods.length * MONTHLY_CREDITS;
  const monthlyUsed = periods.reduce((sum, p) => sum + p.used, 0);
  const monthlyLeft = monthlyLimit - monthlyUsed;
  const topupBalance = wallet?.topupBalance ?? 0;
  const endsAt = periods[0]?.expiresAt ?? null;
  // A renewal is stored as a grant that starts exactly when the running one ends.
  const next = endsAt ? await client.accessGrant.findFirst({ where: { ...paidPassWhere(userId), startsAt: { gte: endsAt }, expiresAt: { gt: endsAt } }, select: { id: true } }) : null;
  return {
    metered: periods.length > 0,
    monthlyLimit,
    monthlyUsed,
    monthlyLeft,
    topupBalance,
    totalAvailable: monthlyLeft + topupBalance,
    periodEndsAt: endsAt ? endsAt.toISOString() : null,
    periodEndsInSeconds: endsAt ? Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / 1000)) : null,
    renewsAtPeriodEnd: !!next,
  };
}

export interface CreditSpend {
  ledgerId: string;
  credits: number;
  fromAllowance: number;
  fromTopup: number;
}

/** Spends the action's credits (all or nothing). Returns null for a free action. Throws CreditLimitError when short. */
export async function spendCredits(userId: string, action: CreditActionKey, toolKey: string | null = null, now = new Date()): Promise<CreditSpend | null> {
  const cost = creditCostOf(action);
  if (cost <= 0) return null;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
    const periods = await activePeriods(tx, userId, now);
    // Soonest-ending period first: those credits are the first to be lost.
    const parts: Array<{ periodKey: string; credits: number }> = [];
    let remaining = cost;
    for (const period of periods) {
      if (remaining <= 0) break;
      const take = Math.min(period.left, remaining);
      if (take > 0) {
        parts.push({ periodKey: period.id, credits: take });
        remaining -= take;
      }
    }
    const fromAllowance = cost - remaining;
    const fromTopup = remaining;
    const wallet = await tx.aiCreditWallet.upsert({ where: { userId }, update: {}, create: { userId } });
    if (wallet.topupBalance < fromTopup) {
      const allowanceLeft = periods.reduce((sum, p) => sum + p.left, 0);
      throw new CreditLimitError(cost, allowanceLeft + wallet.topupBalance, periods[0]?.expiresAt ?? null);
    }
    if (fromTopup > 0) await tx.aiCreditWallet.update({ where: { userId }, data: { topupBalance: { decrement: fromTopup } } });
    // One SPEND row (the handle a refund uses); a spend split over a second period adds SPEND_PART rows.
    const [first, ...rest] = parts;
    const row = await tx.aiCreditLedger.create({
      data: { userId, kind: 'SPEND', toolKey, action, credits: cost, fromAllowance: first?.credits ?? 0, fromTopup, periodKey: first?.periodKey ?? TOPUP_PERIOD_KEY },
    });
    for (const [index, part] of rest.entries()) {
      await tx.aiCreditLedger.create({
        data: { userId, kind: 'SPEND_PART', toolKey, action, credits: 0, fromAllowance: part.credits, periodKey: part.periodKey, refId: `${row.id}#${index + 1}` },
      });
    }
    return { ledgerId: row.id, credits: cost, fromAllowance, fromTopup };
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
        data: { userId: spend.userId, kind: 'REFUND', toolKey: spend.toolKey, action: spend.action, credits: spend.credits, fromAllowance: -spend.fromAllowance, fromTopup: -spend.fromTopup, periodKey: spend.periodKey, refId: spend.id },
      });
      const parts = await tx.aiCreditLedger.findMany({ where: { userId: spend.userId, kind: 'SPEND_PART', refId: { startsWith: `${spend.id}#` } } });
      for (const part of parts) {
        await tx.aiCreditLedger.create({
          data: { userId: part.userId, kind: 'REFUND_PART', toolKey: part.toolKey, action: part.action, credits: 0, fromAllowance: -part.fromAllowance, periodKey: part.periodKey, refId: part.id },
        });
      }
      // Credits of a period that has meanwhile ended come back to that period's key and are gone with it.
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
