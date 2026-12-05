/**
 * Universal ecosystem tool access: the per-user row (prisma UserToolAccess) and the per-tool trial settings
 * (prisma ToolAccessConfig) for every tool in config/ecosystemTools.ts.
 * Exports: checkToolAccess, getToolAccessConfig, startAutoTrial, ToolAccessError and the types.
 * Admin actions (grant / extend / revoke / settings / test credits): ./adminToolAccessService.ts.
 *
 * This file only answers "does the ECOSYSTEM row give access right now". The full decision (paid pass, course,
 * admin grant, the capped AiToolTrial ...) stays in services/marketplace/digitalToolAccessService.ts, which calls
 * checkToolAccess as one more source; credits for the trial's AI actions are spent there too.
 */
import { Prisma, type ToolAccessStatus, type UserToolAccess } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ecosystemTool, isEcosystemToolKey } from '../../config/ecosystemTools';
import { TOPUP_PERIOD_KEY } from '../aiCredits/creditService';
import { checkTrialAbuse, recordTrialNetwork, type TrialAbuseCode } from '../marketplace/trialAbuseGuard';

const DAY_MS = 86_400_000;

export type ToolAccessState = ToolAccessStatus | 'none';

export interface ToolAccessCheck {
  toolKey: string;
  allowed: boolean;
  /** none = no row yet (the auto-trial may still be offered). */
  status: ToolAccessState;
  expiresAt: Date | null;
  isUnlimited: boolean;
  /** Whole days left, rounded up (0 when not allowed, null when unlimited). */
  daysLeft: number | null;
  trialUsed: boolean;
}

export interface ToolAccessSettings {
  toolKey: string;
  autoTrialEnabled: boolean;
  defaultTrialDays: number;
  trialCredits: number;
  /** Admin-set tutorial video (validated https URL), null when none. */
  tutorialVideoUrl: string | null;
  /** false = the registry default, no admin has saved settings yet. */
  saved: boolean;
}

export type ToolAccessErrorCode = 'UNKNOWN_TOOL' | 'UNKNOWN_USER' | 'INVALID_INPUT' | 'TRIAL_DISABLED' | 'ALREADY_HAS_ACCESS' | 'REVOKED' | 'SHOWCASE_FULL' | 'SHOWCASE_NOT_FOUND' | 'SHOWCASE_ORDER_MISMATCH' | TrialAbuseCode;
export class ToolAccessError extends Error {
  constructor(public code: ToolAccessErrorCode, message: string, public status = 409) { super(message); }
}

/** The status a row really has at `now` (a trial/active row whose date passed is expired). */
export function effectiveStatus(row: Pick<UserToolAccess, 'status' | 'expiresAt' | 'isUnlimited'>, now = new Date()): ToolAccessStatus {
  if (row.status === 'revoked' || row.status === 'expired') return row.status;
  if (row.isUnlimited) return row.status;
  if (!row.expiresAt || row.expiresAt <= now) return 'expired';
  return row.status;
}

export function toCheck(toolKey: string, row: UserToolAccess | null, now = new Date()): ToolAccessCheck {
  if (!row) return { toolKey, allowed: false, status: 'none', expiresAt: null, isUnlimited: false, daysLeft: 0, trialUsed: false };
  const status = effectiveStatus(row, now);
  const allowed = status === 'trial' || status === 'active';
  const daysLeft = !allowed ? 0 : row.isUnlimited ? null : Math.max(0, Math.ceil(((row.expiresAt as Date).getTime() - now.getTime()) / DAY_MS));
  return { toolKey, allowed, status, expiresAt: row.expiresAt, isUnlimited: allowed && row.isUnlimited, daysLeft, trialUsed: !!row.trialUsedAt };
}

/**
 * The guard every ecosystem tool API goes through (via requireDigitalToolAccess). Checks status and date; a row
 * whose date has passed is written back as `expired`, so admin lists and reports show the truth.
 */
export async function checkToolAccess(userId: string, toolKey: string, now = new Date()): Promise<ToolAccessCheck> {
  if (!isEcosystemToolKey(toolKey)) return toCheck(toolKey, null, now);
  const row = await prisma.userToolAccess.findUnique({ where: { userId_toolKey: { userId, toolKey } } });
  const check = toCheck(toolKey, row, now);
  if (row && check.status === 'expired' && row.status !== 'expired') {
    // Conditional on the old values: an admin extension that lands at the same moment is never overwritten.
    await prisma.userToolAccess.updateMany({ where: { id: row.id, status: row.status, expiresAt: row.expiresAt, isUnlimited: false }, data: { status: 'expired' } })
      .catch((err) => console.error('[tool-access] expire write-back failed:', err));
  }
  return check;
}

export async function getToolAccessConfig(toolKey: string): Promise<ToolAccessSettings> {
  const tool = ecosystemTool(toolKey);
  if (!tool) throw new ToolAccessError('UNKNOWN_TOOL', 'Unknown ecosystem tool.', 404);
  const row = await prisma.toolAccessConfig.findUnique({ where: { toolKey } });
  if (!row) return { toolKey, ...tool.defaults, tutorialVideoUrl: null, saved: false };
  return { toolKey, autoTrialEnabled: row.autoTrialEnabled, defaultTrialDays: row.defaultTrialDays, trialCredits: row.trialCredits, tutorialVideoUrl: row.tutorialVideoUrl, saved: true };
}

const ABUSE_MESSAGES: Record<TrialAbuseCode, string> = {
  TRIAL_EMAIL_UNVERIFIED: 'Please confirm your email address before starting a free trial.',
  TRIAL_ALREADY_USED: 'You have already used the free trial for this tool.',
  TRIAL_NETWORK_LIMIT: 'Too many free trials of this tool were started from your network. You can buy access right away.',
};

/**
 * Starts the user's one free trial of an ecosystem tool (called right after sign-in by <ToolAccessGate>).
 * Once-only: any existing row (a used trial, an admin grant, a revoke) means no new trial; the unique
 * (userId, toolKey) index makes two parallel calls safe. The trial's credits go into the wallet in the same
 * transaction, keyed by the row id, so they can never be given twice.
 */
export async function startAutoTrial(userId: string, toolKey: string, opts: { ip?: string | null; now?: Date } = {}): Promise<ToolAccessCheck> {
  const config = await getToolAccessConfig(toolKey);
  if (!config.autoTrialEnabled) throw new ToolAccessError('TRIAL_DISABLED', 'This tool has no free trial right now.', 403);
  const now = opts.now ?? new Date();
  const existing = await prisma.userToolAccess.findUnique({ where: { userId_toolKey: { userId, toolKey } } });
  if (existing) {
    const check = toCheck(toolKey, existing, now);
    if (check.allowed) throw new ToolAccessError('ALREADY_HAS_ACCESS', 'You already have access to this tool.');
    if (existing.status === 'revoked') throw new ToolAccessError('REVOKED', 'Access to this tool was stopped by the CDC team.', 403);
    throw new ToolAccessError('TRIAL_ALREADY_USED', ABUSE_MESSAGES.TRIAL_ALREADY_USED);
  }
  const abuse = await checkTrialAbuse({ userId, product: { kind: 'ecosystem', toolKey }, ip: opts.ip, now });
  if (abuse) throw new ToolAccessError(abuse, ABUSE_MESSAGES[abuse], abuse === 'TRIAL_EMAIL_UNVERIFIED' ? 403 : 409);
  let row: UserToolAccess;
  try {
    row = await prisma.$transaction(async (tx) => {
      // Same lock order as spendCredits / completeAiCreditTopup (the user row first): no deadlock with a spend.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
      const created = await tx.userToolAccess.create({
        data: { userId, toolKey, status: 'trial', expiresAt: new Date(now.getTime() + config.defaultTrialDays * DAY_MS), trialUsedAt: now },
      });
      if (config.trialCredits > 0) {
        await tx.aiCreditWallet.upsert({ where: { userId }, update: { topupBalance: { increment: config.trialCredits } }, create: { userId, topupBalance: config.trialCredits } });
        await tx.aiCreditLedger.create({ data: { userId, kind: 'TRIAL_BONUS', toolKey, credits: config.trialCredits, periodKey: TOPUP_PERIOD_KEY, refId: `tool-trial:${created.id}` } });
      }
      return created;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ToolAccessError('TRIAL_ALREADY_USED', ABUSE_MESSAGES.TRIAL_ALREADY_USED);
    }
    throw err;
  }
  await recordTrialNetwork(userId, opts.ip);
  return toCheck(toolKey, row, now);
}
