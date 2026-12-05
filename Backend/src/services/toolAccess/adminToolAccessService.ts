/**
 * Admin side of the universal ecosystem tool access (routes/admin/adminToolAccess.ts):
 * listUserToolAccess, extendToolAccess (+N days / until a date / unlimited), revokeToolAccess,
 * listToolAccessConfigs, saveToolAccessConfig and grantTestCredits (AI credits for a tester, no payment).
 * Every change is audited by the route (logAdminAction). User-side checks and the auto-trial: ./toolAccessService.ts.
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ECOSYSTEM_TOOLS, TOOL_ACCESS_LIMITS, ecosystemTool } from '../../config/ecosystemTools';
import { TOPUP_PERIOD_KEY } from '../aiCredits/creditService';
import { resolveDigitalToolAccess, type DigitalToolAccessSource } from '../marketplace/digitalToolAccessService';
import { ToolAccessError, getToolAccessConfig, toCheck, type ToolAccessCheck, type ToolAccessSettings } from './toolAccessService';

const DAY_MS = 86_400_000;

export interface AdminToolAccessRow extends ToolAccessCheck {
  name: string;
  /** The source that really opens the tool for this user (PAID, COURSE, ECOSYSTEM, TRIAL ... or NONE). */
  effectiveSource: DigitalToolAccessSource;
  grantedByAdminId: string | null;
  trialUsedAt: Date | null;
  updatedAt: Date | null;
  config: ToolAccessSettings;
}

function assertTool(toolKey: string) {
  if (!ecosystemTool(toolKey)) throw new ToolAccessError('UNKNOWN_TOOL', 'Unknown ecosystem tool.', 404);
}

async function requireUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true } });
  if (!user) throw new ToolAccessError('UNKNOWN_USER', 'User not found.', 404);
  return user;
}

export async function listUserToolAccess(userId: string, now = new Date()) {
  const user = await requireUser(userId);
  const [rows, wallet] = await Promise.all([
    prisma.userToolAccess.findMany({ where: { userId } }),
    prisma.aiCreditWallet.findUnique({ where: { userId }, select: { topupBalance: true } }),
  ]);
  const tools: AdminToolAccessRow[] = [];
  for (const tool of ECOSYSTEM_TOOLS) {
    const row = rows.find((r) => r.toolKey === tool.key) ?? null;
    const [config, effective] = await Promise.all([getToolAccessConfig(tool.key), resolveDigitalToolAccess(userId, user.email, tool.key)]);
    tools.push({
      ...toCheck(tool.key, row, now),
      name: tool.name,
      effectiveSource: effective.source,
      grantedByAdminId: row?.grantedByAdminId ?? null,
      trialUsedAt: row?.trialUsedAt ?? null,
      updatedAt: row?.updatedAt ?? null,
      config,
    });
  }
  return { user, creditBalance: wallet?.topupBalance ?? 0, tools };
}

export type ExtendInput = { days: number } | { until: Date } | { unlimited: true };

/**
 * Grants or extends access (status becomes `active`, also after a revoke). +N days counts from the current end
 * when access is still running, otherwise from now, so an extension never shortens anything.
 */
export async function extendToolAccess(adminId: string, userId: string, toolKey: string, input: ExtendInput, now = new Date()): Promise<ToolAccessCheck> {
  assertTool(toolKey);
  await requireUser(userId);
  const current = await prisma.userToolAccess.findUnique({ where: { userId_toolKey: { userId, toolKey } } });
  const running = current ? toCheck(toolKey, current, now) : null;
  let data: { expiresAt: Date | null; isUnlimited: boolean };
  if ('unlimited' in input) {
    data = { expiresAt: null, isUnlimited: true };
  } else if ('days' in input) {
    if (!Number.isInteger(input.days) || input.days < TOOL_ACCESS_LIMITS.minDays || input.days > TOOL_ACCESS_LIMITS.maxDays) {
      throw new ToolAccessError('INVALID_INPUT', `Days must be ${TOOL_ACCESS_LIMITS.minDays}-${TOOL_ACCESS_LIMITS.maxDays}.`, 400);
    }
    const base = running?.allowed && !running.isUnlimited && running.expiresAt ? running.expiresAt : now;
    data = { expiresAt: new Date(base.getTime() + input.days * DAY_MS), isUnlimited: false };
  } else {
    if (!(input.until instanceof Date) || Number.isNaN(input.until.getTime()) || input.until <= now) {
      throw new ToolAccessError('INVALID_INPUT', 'The end date must be in the future.', 400);
    }
    if (input.until.getTime() - now.getTime() > TOOL_ACCESS_LIMITS.maxDays * DAY_MS) throw new ToolAccessError('INVALID_INPUT', 'The end date is too far away.', 400);
    data = { expiresAt: input.until, isUnlimited: false };
  }
  const row = await prisma.userToolAccess.upsert({
    where: { userId_toolKey: { userId, toolKey } },
    update: { ...data, status: 'active', grantedByAdminId: adminId },
    create: { userId, toolKey, ...data, status: 'active', grantedByAdminId: adminId },
  });
  return toCheck(toolKey, row, now);
}

/**
 * Stops the ecosystem access at once (a revoked row also blocks the auto-trial). It does not cancel a paid pass,
 * a course or an AccessGrant: those are money / other admin decisions with their own screens.
 */
export async function revokeToolAccess(adminId: string, userId: string, toolKey: string, now = new Date()): Promise<ToolAccessCheck> {
  assertTool(toolKey);
  await requireUser(userId);
  const row = await prisma.userToolAccess.upsert({
    where: { userId_toolKey: { userId, toolKey } },
    update: { status: 'revoked', isUnlimited: false, grantedByAdminId: adminId },
    create: { userId, toolKey, status: 'revoked', grantedByAdminId: adminId },
  });
  return toCheck(toolKey, row, now);
}

export async function listToolAccessConfigs() {
  return Promise.all(ECOSYSTEM_TOOLS.map(async (tool) => ({ name: tool.name, path: tool.path, standaloneHost: tool.standaloneHost, ...(await getToolAccessConfig(tool.key)) })));
}

export async function saveToolAccessConfig(adminId: string, toolKey: string, input: { autoTrialEnabled: boolean; defaultTrialDays: number; trialCredits: number; tutorialVideoUrl?: string | null }) {
  assertTool(toolKey);
  const data = {
    autoTrialEnabled: input.autoTrialEnabled, defaultTrialDays: input.defaultTrialDays, trialCredits: input.trialCredits, updatedByAdminId: adminId,
    // Left out = keep the saved video; null or "" = remove it.
    ...(input.tutorialVideoUrl !== undefined ? { tutorialVideoUrl: input.tutorialVideoUrl || null } : {}),
  };
  await prisma.toolAccessConfig.upsert({ where: { toolKey }, update: data, create: { toolKey, ...data } });
  return getToolAccessConfig(toolKey);
}

/** Puts test credits in the user's wallet (they never expire, like a top-up); one ADMIN_GRANT ledger row per grant. */
export async function grantTestCredits(adminId: string, userId: string, credits: number, toolKey: string | null): Promise<number> {
  await requireUser(userId);
  if (!Number.isInteger(credits) || credits < 1 || credits > TOOL_ACCESS_LIMITS.maxTestCredits) {
    throw new ToolAccessError('INVALID_INPUT', `Credits must be 1-${TOOL_ACCESS_LIMITS.maxTestCredits}.`, 400);
  }
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`);
    const wallet = await tx.aiCreditWallet.upsert({ where: { userId }, update: { topupBalance: { increment: credits } }, create: { userId, topupBalance: credits } });
    await tx.aiCreditLedger.create({ data: { userId, kind: 'ADMIN_GRANT', toolKey, credits, periodKey: TOPUP_PERIOD_KEY, refId: `admin:${adminId}:${randomUUID()}` } });
    return wallet.topupBalance;
  });
}
