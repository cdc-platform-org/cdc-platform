/**
 * Abuse checks that run before any free trial starts (AI tool trials in
 * aiToolTrialService.ts, the learning trial in learning/learningTrialService.ts,
 * the universal ecosystem auto-trial in toolAccess/toolAccessService.ts).
 * Exports: TRIAL_NETWORK_LIMIT, TRIAL_NETWORK_WINDOW_DAYS, canonicalEmail,
 * checkTrialAbuse, TrialAbuseCode.
 *
 * "One trial per account" is enforced by unique indexes in those services.
 * This file closes the cheap ways around it, without a schema change:
 *   1. the account's email must be verified (a throwaway address that never
 *      received our mail cannot start a trial);
 *   2. an address that only differs by dots or a +tag (gmail.a+1@…) counts
 *      as the SAME address as one that already used this trial;
 *   3. one network address (exact IPv4, /64-ish IPv6) may start at most
 *      TRIAL_NETWORK_LIMIT trials of one product per window. The limit is
 *      above 1 on purpose: a school class or an office shares one IP. Only
 *      addresses trials were STARTED from count (not every login), and IPv4
 *      is matched exactly, not by /24, so a mobile carrier's shared ranges
 *      do not lock out unrelated customers.
 * recordTrialNetwork() stores the IP a trial was started from as a
 * login_events row (userAgent 'trial-start'), so no new column is needed; it
 * is a speed bump, not proof of identity.
 *
 * Known limit: email/password sign-ups are marked verified at registration
 * (routes/auth/credentials.ts), so check 1 only stops accounts whose email
 * was explicitly unverified; real mailbox proof needs its own column.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ipSubnet, recordLoginEvent } from '../account/sessionAnomalyService';

// TRIAL_NETWORK_LIMIT env: 0 switches the network check off (e.g. if the API
// ever sits behind a proxy that hides client IPs); unset = 5.
const envLimit = Number.parseInt(process.env.TRIAL_NETWORK_LIMIT ?? '', 10);
export const TRIAL_NETWORK_LIMIT = Number.isFinite(envLimit) && envLimit >= 0 ? envLimit : 5;
export const TRIAL_NETWORK_WINDOW_DAYS = 30;

export type TrialAbuseCode = 'TRIAL_EMAIL_UNVERIFIED' | 'TRIAL_ALREADY_USED' | 'TRIAL_NETWORK_LIMIT';

// 'ecosystem' = the universal auto-trial of services/toolAccess/ (user_tool_access rows that used their trial).
export type TrialProduct = { kind: 'ai-tool'; toolKey: string } | { kind: 'ecosystem'; toolKey: string } | { kind: 'learning' };

// userAgent value of the login_events rows written by recordTrialNetwork.
const TRIAL_START_MARK = 'trial-start';

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

/** Lowercase, drop a +tag; for Gmail also drop dots (Gmail ignores them). */
export function canonicalEmail(email: string): string {
  const lower = email.trim().toLowerCase();
  const at = lower.lastIndexOf('@');
  if (at < 1) return lower;
  let local = lower.slice(0, at).split('+')[0];
  let domain = lower.slice(at + 1);
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

// SQL twin of canonicalEmail(); must stay in step with it (see the unit test).
const CANONICAL_EMAIL_SQL = Prisma.sql`
  CASE WHEN split_part(lower(u.email), '@', 2) IN ('gmail.com', 'googlemail.com')
    THEN replace(split_part(split_part(lower(u.email), '@', 1), '+', 1), '.', '') || '@gmail.com'
    ELSE split_part(split_part(lower(u.email), '@', 1), '+', 1) || '@' || split_part(lower(u.email), '@', 2)
  END`;

// Rows of this product's trials, as (userId, startedAt). Fixed fragments
// only: the product kind never reaches the SQL as text.
function trialRows(product: TrialProduct): Prisma.Sql {
  if (product.kind === 'ai-tool') return Prisma.sql`SELECT t."userId" AS "userId", t."startedAt" AS "startedAt" FROM ai_tool_trials t WHERE t."toolKey" = ${product.toolKey}`;
  if (product.kind === 'ecosystem') return Prisma.sql`SELECT t."userId" AS "userId", t."trialUsedAt" AS "startedAt" FROM user_tool_access t WHERE t."toolKey" = ${product.toolKey} AND t."trialUsedAt" IS NOT NULL`;
  return Prisma.sql`SELECT t."userId" AS "userId", t."startedAt" AS "startedAt" FROM learning_trials t`;
}

function usableIp(ip: string | null | undefined): string | null {
  if (!ip || ip === 'unknown') return null;
  const clean = ip.replace(/^::ffff:/, '');
  // Local / private addresses say nothing about who is behind them (tests, dev, proxies).
  if (clean === '::1' || clean.startsWith('127.') || clean.startsWith('10.') || clean.startsWith('192.168.')) return null;
  // 172.16.0.0/12 (private) and 100.64.0.0/10 (carrier-grade NAT, shared by a whole carrier).
  const [a, b] = clean.split('.').map(Number);
  if (clean.includes('.') && ((a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127))) return null;
  return clean;
}

/**
 * Returns null when the trial may start, or the reason it may not.
 * Never throws for a missing IP: the network check is simply skipped.
 */
export async function checkTrialAbuse(input: { userId: string; product: TrialProduct; ip?: string | null; now?: Date }): Promise<TrialAbuseCode | null> {
  const { userId, product } = input;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } });
  if (!user) return 'TRIAL_ALREADY_USED';
  if (!user.emailVerifiedAt) return 'TRIAL_EMAIL_UNVERIFIED';

  const canonical = canonicalEmail(user.email);
  const sameEmail = await prisma.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found FROM (${trialRows(product)}) tr
    JOIN users u ON u.id = tr."userId"
    WHERE u.id <> ${userId} AND ${CANONICAL_EMAIL_SQL} = ${canonical}
    LIMIT 1`;
  if (sameEmail.length > 0) return 'TRIAL_ALREADY_USED';

  const ip = usableIp(input.ip);
  if (!ip || TRIAL_NETWORK_LIMIT === 0) return null;
  // IPv4: the exact address. IPv6: the ~/64 one customer usually gets.
  // ipSubnet returns hex digits and colons only, so it is safe inside LIKE.
  const subnet = ipSubnet(ip);
  const pattern = ip.includes('.') || subnet === ip ? ip : `${subnet}:%`;
  const since = new Date((input.now ?? new Date()).getTime() - TRIAL_NETWORK_WINDOW_DAYS * 86_400_000);
  const rows = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(DISTINCT tr."userId") AS n FROM (${trialRows(product)}) tr
    WHERE tr."userId" <> ${userId} AND tr."startedAt" >= ${since}
      AND EXISTS (
        SELECT 1 FROM login_events le
        WHERE le."userId" = tr."userId" AND le."createdAt" >= ${since}
          AND le."userAgent" = ${TRIAL_START_MARK} AND le.ip LIKE ${pattern}
      )`;
  const count = Number(rows[0]?.n ?? 0);
  return count >= TRIAL_NETWORK_LIMIT ? 'TRIAL_NETWORK_LIMIT' : null;
}

/** After a trial started: remember the network it came from (see header). Never throws. */
export async function recordTrialNetwork(userId: string, ip: string | null | undefined): Promise<void> {
  const usable = usableIp(ip);
  if (!usable) return;
  await recordLoginEvent(userId, usable, TRIAL_START_MARK).catch(() => undefined);
}
