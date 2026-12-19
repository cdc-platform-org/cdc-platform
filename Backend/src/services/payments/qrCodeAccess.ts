/**
 * Who may make a LEGO QR code, and what it costs. Every account gets QR_FREE_CODES free permanent codes; after that a plan is
 * needed: monthly 29 GEL (30 days) or annual 249 GEL (365 days), each with up to QR_PLAN_DAILY_LIMIT new codes per rolling 24 h.
 * Link codes stay valid forever (a static link, nothing expires with the plan). A code for an uploaded file is a counted short link,
 * served within the owner's monthly traffic of their current tier (services/qrUploads/qrLimits.ts), so after a plan ends it falls to the free cap. Platform admins are exempt.
 *
 * A plan is one COMPLETED BogPayment with purpose QR_CODE and referenceId QR_PLAN_MONTHLY / QR_PLAN_ANNUAL; nothing else is granted
 * (bogCallback only marks it COMPLETED), and a refunded payment stops counting because its status changes. Several payments stack:
 * a renewal bought before expiry starts when the previous one ends. Every issued code is one qr_code_issues row (free quota,
 * daily limit). HTTP: routes/payments/qrCodeCheckout.ts.
 *
 * Launch promo (qrPromo.ts): until 31 March 2027 an account without a plan gets every code free (source PROMO, within the daily
 * limit) and keeps its 5 free codes for after the promo. An active plan still spends plan codes, so paid behaviour does not change.
 */
import { prisma } from '../../lib/prisma';
import { QR_PROMO_ENDS_AT, isQrPromoActive } from './qrPromo';

export const QR_FREE_CODES = 5;
export const QR_PLAN_DAILY_LIMIT = 50;
export const QR_PLAN_MONTHLY = 'qr-plan-monthly';
export const QR_PLAN_ANNUAL = 'qr-plan-annual';

export const QR_PLANS = {
  monthly: { referenceId: QR_PLAN_MONTHLY, priceTetri: 2900, days: 30, basketName: 'CDC LEGO QR generator - monthly plan' },
  annual: { referenceId: QR_PLAN_ANNUAL, priceTetri: 24900, days: 365, basketName: 'CDC LEGO QR generator - annual plan' },
} as const;
export type QrPlanKey = keyof typeof QR_PLANS;
export const isQrPlanKey = (v: unknown): v is QrPlanKey => v === 'monthly' || v === 'annual';
const PLAN_BY_REFERENCE = { [QR_PLAN_MONTHLY]: QR_PLANS.monthly, [QR_PLAN_ANNUAL]: QR_PLANS.annual } as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface QrPlanState { active: boolean; planKey: QrPlanKey | null; expiresAt: Date | null }

/** Chains the user's COMPLETED plan payments in order of payment; the plan is active while now is before the last end. */
export async function activeQrPlan(userId: string, now = new Date()): Promise<QrPlanState> {
  const payments = await prisma.bogPayment.findMany({
    where: { userId, purpose: 'QR_CODE', status: 'COMPLETED', referenceId: { in: [QR_PLAN_MONTHLY, QR_PLAN_ANNUAL] } },
    orderBy: { createdAt: 'asc' },
    select: { referenceId: true, createdAt: true, completedAt: true },
  });
  let end = 0;
  let planKey: QrPlanKey | null = null;
  for (const p of payments) {
    const plan = PLAN_BY_REFERENCE[p.referenceId as keyof typeof PLAN_BY_REFERENCE];
    if (!plan) continue;
    const start = Math.max(end, (p.completedAt ?? p.createdAt).getTime());
    end = start + plan.days * DAY_MS;
    if (end > now.getTime() && start <= now.getTime()) planKey = plan === QR_PLANS.annual ? 'annual' : 'monthly';
  }
  const active = end > now.getTime();
  return { active, planKey: active ? planKey : null, expiresAt: active ? new Date(end) : null };
}

export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, adminRole: true } });
  return user?.role === 'SuperAdmin' || Boolean(user?.adminRole);
}

export interface QrAccessStatus {
  isAdmin: boolean;
  free: { limit: number; used: number; remaining: number };
  plan: QrPlanState;
  /** Codes of the path the next code takes: PLAN rows while a plan is active, else PROMO rows during the promo. */
  daily: { limit: number; used: number; remaining: number };
  promo: { active: boolean; endsAt: Date };
}

export async function getQrAccessStatus(userId: string, now = new Date()): Promise<QrAccessStatus> {
  const dayStart = new Date(now.getTime() - DAY_MS);
  const [isAdmin, plan, freeUsed, planDayUsed, promoDayUsed] = await Promise.all([
    isPlatformAdmin(userId),
    activeQrPlan(userId, now),
    prisma.qrCodeIssue.count({ where: { userId, source: 'FREE' } }),
    prisma.qrCodeIssue.count({ where: { userId, source: 'PLAN', createdAt: { gte: dayStart } } }),
    prisma.qrCodeIssue.count({ where: { userId, source: 'PROMO', createdAt: { gte: dayStart } } }),
  ]);
  const promoActive = isQrPromoActive(now);
  const dayUsed = !plan.active && promoActive ? promoDayUsed : planDayUsed;
  return {
    isAdmin,
    free: { limit: QR_FREE_CODES, used: freeUsed, remaining: Math.max(0, QR_FREE_CODES - freeUsed) },
    plan,
    daily: { limit: QR_PLAN_DAILY_LIMIT, used: dayUsed, remaining: Math.max(0, QR_PLAN_DAILY_LIMIT - dayUsed) },
    // A copy, so no caller can move the shared cutoff by mutating the Date it got.
    promo: { active: promoActive, endsAt: new Date(QR_PROMO_ENDS_AT.getTime()) },
  };
}

export type QrIssueResult =
  | { allowed: true; reason: 'ADMIN' | 'PLAN' | 'PROMO' | 'FREE_QUOTA' }
  | { allowed: false; code: 'PAYMENT_REQUIRED' | 'DAILY_LIMIT' };

/**
 * Spends one code: an active plan first, else a promo code while the promo runs (both within the daily limit), else one of the
 * free codes, else payment is required. Checking and recording happen under a per-user advisory lock, so two parallel requests
 * cannot both take the last free code or the 50th.
 */
export async function issueQrCode(userId: string, now = new Date()): Promise<QrIssueResult> {
  if (await isPlatformAdmin(userId)) return { allowed: true, reason: 'ADMIN' };
  const plan = await activeQrPlan(userId, now);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qr-issue:${userId}`}))`;
    if (plan.active) {
      const used = await tx.qrCodeIssue.count({ where: { userId, source: 'PLAN', createdAt: { gte: new Date(now.getTime() - DAY_MS) } } });
      if (used >= QR_PLAN_DAILY_LIMIT) return { allowed: false, code: 'DAILY_LIMIT' } as const;
      await tx.qrCodeIssue.create({ data: { userId, source: 'PLAN' } });
      return { allowed: true, reason: 'PLAN' } as const;
    }
    if (isQrPromoActive(now)) {
      const used = await tx.qrCodeIssue.count({ where: { userId, source: 'PROMO', createdAt: { gte: new Date(now.getTime() - DAY_MS) } } });
      if (used >= QR_PLAN_DAILY_LIMIT) return { allowed: false, code: 'DAILY_LIMIT' } as const;
      await tx.qrCodeIssue.create({ data: { userId, source: 'PROMO' } });
      return { allowed: true, reason: 'PROMO' } as const;
    }
    const freeUsed = await tx.qrCodeIssue.count({ where: { userId, source: 'FREE' } });
    if (freeUsed >= QR_FREE_CODES) return { allowed: false, code: 'PAYMENT_REQUIRED' } as const;
    await tx.qrCodeIssue.create({ data: { userId, source: 'FREE' } });
    return { allowed: true, reason: 'FREE_QUOTA' } as const;
  });
}
