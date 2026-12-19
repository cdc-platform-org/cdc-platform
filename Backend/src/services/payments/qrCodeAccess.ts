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
 * Freemium (owner decision 2026-12-19): a BASE code (a link, a photo or Photos -> PDF, see QR_BASE_KINDS; the photo ones open the
 * viewer with the CDC corner button) is free for every registered user, before and after the promo, within the daily limit (source
 * BASE). Launch promo (qrPromo.ts, until LEGO_QR_PROMO_UNTIL): every other code is free too (source PROMO, within the same daily
 * limit) and the 5 free codes are kept for after the promo. After the cutoff the other kinds (an uploaded document; video needs a
 * plan to upload at all) spend the 5 free codes, then need a plan, with no code change. An active plan still spends plan codes.
 * The code itself is drawn in the browser, so the per-code count is a nudge, not a lock (anyone can paste a link into any QR tool):
 * the paid limits that are enforced are on uploads (qrUploads/qrLimits.ts) and on removing the CDC button (qrUploads/qrBranding.ts).
 */
import { prisma } from '../../lib/prisma';
import { isQrPromoActive, qrPromoEndsAt } from './qrPromo';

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

/** What a code is made of; the tool sends it with each spend (routes/payments/qrCodeCheckout.ts). */
export const QR_CODE_KINDS = ['link', 'image', 'pdf', 'document', 'video'] as const;
export type QrCodeKind = (typeof QR_CODE_KINDS)[number];
/** Free for every registered user, also after the promo: a link, a photo and Photos -> PDF (both open the photo viewer). */
export const QR_BASE_KINDS: readonly QrCodeKind[] = ['link', 'image', 'pdf'];
export const isQrBaseKind = (kind: QrCodeKind | null | undefined): boolean => kind != null && QR_BASE_KINDS.includes(kind);
/** Sources of the codes that cost nothing without a plan; they share one daily limit. */
const FREE_DAILY_SOURCES = ['PROMO', 'BASE'];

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
  /** Codes of the path the next code takes: PLAN rows while a plan is active, else the free daily codes (PROMO + BASE rows). */
  daily: { limit: number; used: number; remaining: number };
  promo: { active: boolean; endsAt: Date };
}

export async function getQrAccessStatus(userId: string, now = new Date()): Promise<QrAccessStatus> {
  const dayStart = new Date(now.getTime() - DAY_MS);
  const [isAdmin, plan, freeUsed, planDayUsed, freeDayUsed] = await Promise.all([
    isPlatformAdmin(userId),
    activeQrPlan(userId, now),
    prisma.qrCodeIssue.count({ where: { userId, source: 'FREE' } }),
    prisma.qrCodeIssue.count({ where: { userId, source: 'PLAN', createdAt: { gte: dayStart } } }),
    prisma.qrCodeIssue.count({ where: { userId, source: { in: FREE_DAILY_SOURCES }, createdAt: { gte: dayStart } } }),
  ]);
  const promoActive = isQrPromoActive(now);
  const dayUsed = plan.active ? planDayUsed : freeDayUsed;
  return {
    isAdmin,
    free: { limit: QR_FREE_CODES, used: freeUsed, remaining: Math.max(0, QR_FREE_CODES - freeUsed) },
    plan,
    daily: { limit: QR_PLAN_DAILY_LIMIT, used: dayUsed, remaining: Math.max(0, QR_PLAN_DAILY_LIMIT - dayUsed) },
    promo: { active: promoActive, endsAt: qrPromoEndsAt() },
  };
}

export type QrIssueResult =
  | { allowed: true; reason: 'ADMIN' | 'PLAN' | 'BASE' | 'PROMO' | 'FREE_QUOTA' }
  | { allowed: false; code: 'PAYMENT_REQUIRED' | 'DAILY_LIMIT' };

/**
 * Spends one code of `kind` (null = not said, e.g. an older open page: treated as a non-base code): an active plan first, else a
 * base code (always) or any code while the promo runs (all within the shared daily limit), else one of the 5 free codes, else
 * payment is required. Checking and recording happen under a per-user advisory lock, so two parallel requests cannot both take
 * the last free code or the 50th.
 */
export async function issueQrCode(userId: string, kind: QrCodeKind | null = null, now = new Date()): Promise<QrIssueResult> {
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
    const source = isQrBaseKind(kind) ? 'BASE' : isQrPromoActive(now) ? 'PROMO' : null;
    if (source) {
      const used = await tx.qrCodeIssue.count({ where: { userId, source: { in: FREE_DAILY_SOURCES }, createdAt: { gte: new Date(now.getTime() - DAY_MS) } } });
      if (used >= QR_PLAN_DAILY_LIMIT) return { allowed: false, code: 'DAILY_LIMIT' } as const;
      await tx.qrCodeIssue.create({ data: { userId, source } });
      return { allowed: true, reason: source } as const;
    }
    const freeUsed = await tx.qrCodeIssue.count({ where: { userId, source: 'FREE' } });
    if (freeUsed >= QR_FREE_CODES) return { allowed: false, code: 'PAYMENT_REQUIRED' } as const;
    await tx.qrCodeIssue.create({ data: { userId, source: 'FREE' } });
    return { allowed: true, reason: 'FREE_QUOTA' } as const;
  });
}
