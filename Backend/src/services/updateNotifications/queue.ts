/**
 * @fileoverview The send queue behind update e-mails: fan-out, atomic claim, one send, retry rules.
 *
 * Fan-out: ONE `INSERT … SELECT … ON CONFLICT DO NOTHING` creates a PENDING row per opted-in, approved, not-banned,
 * not-deleted user. It is a single statement, so either every row exists or none does (no half-queued event), it
 * is fast for any user count, and the UNIQUE (eventKey, userId) index makes a second run a no-op.
 * Claim: a worker takes a row with an optimistic `updateMany` (status + updatedAt must still match, count must be 1),
 * so two workers (the in-process loop and a cron call) can never send the same row.
 * Send: opt-in and eligibility are re-checked from the database immediately before sending; a failure is stored on
 * the row and never stops the rest. Retries: FAILED rows (up to MAX_ATTEMPTS, 15 min apart) and rows abandoned in
 * SENDING by a crashed worker are picked up again; Resend's idempotency key covers the "sent but not recorded" case.
 * Lives elsewhere: dispatching/tracking is dispatcher.ts, entry points are index.ts.
 */
import { UpdateNotificationLog, UpdateNotificationStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { MAX_ATTEMPTS, RETRY_DELAY_MS, STALE_SENDING_MS, sendIntervalMs } from './config';
import { EventContent, KIND_BY_EVENT_TYPE, UpdateEventType, loadEventContent, parseEventKey } from './events';
import { resolveUpdateLocale } from './locales';
import { canSendUpdateEmails, sendUpdateEmail } from './sender';
import { buildUpdateEmail } from './template';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RecipientState {
  email: string;
  status: string;
  isBanned: boolean;
  deletionRequestedAt: Date | null;
  dataPurgedAt: Date | null;
  emailUpdatesOptIn: boolean;
}

/** Same rule as the SQL in enqueueEvent, applied again at send time. */
export function isEligibleRecipient(user: RecipientState): boolean {
  return (
    user.emailUpdatesOptIn &&
    user.status === 'APPROVED' &&
    !user.isBanned &&
    !user.deletionRequestedAt &&
    !user.dataPurgedAt &&
    EMAIL_PATTERN.test(user.email)
  );
}

/**
 * Queues the event for every eligible user. Returns how many rows were created; 0 when the event was already
 * announced (any row exists for the key), which is what makes "re-save the course" and "publish it again later"
 * silent. Raw SQL on purpose, see the file header; ids are md5 hex (the column is plain TEXT, no uuid type needed).
 */
export async function enqueueEvent(eventKey: string, eventType: UpdateEventType): Promise<number> {
  const alreadyAnnounced = await prisma.updateNotificationLog.findFirst({ where: { eventKey }, select: { id: true } });
  if (alreadyAnnounced) return 0;
  return prisma.$executeRaw`
    INSERT INTO "update_notification_logs" ("id", "eventKey", "eventType", "userId", "status", "attempts", "createdAt", "updatedAt")
    SELECT md5(random()::text || clock_timestamp()::text || u."id" || ${eventKey}::text),
           ${eventKey}::text, ${eventType}::text, u."id", 'PENDING'::"UpdateNotificationStatus", 0,
           timezone('utc', now()), timezone('utc', now())
    FROM "users" u
    WHERE u."emailUpdatesOptIn" = true
      AND u."status" = 'APPROVED'
      AND u."isBanned" = false
      AND u."deletionRequestedAt" IS NULL
      AND u."dataPurgedAt" IS NULL
      AND position('@' in u."email") > 1
    ON CONFLICT ("eventKey", "userId") DO NOTHING`;
}

function dueWhere(now: Date) {
  return {
    OR: [
      { status: 'PENDING' as const },
      { status: 'FAILED' as const, attempts: { lt: MAX_ATTEMPTS }, updatedAt: { lt: new Date(now.getTime() - RETRY_DELAY_MS) } },
      { status: 'SENDING' as const, attempts: { lt: MAX_ATTEMPTS }, updatedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
    ],
  };
}

/** Takes the oldest due row for this worker, or null when nothing is due. */
export async function claimNextDue(now: Date = new Date()): Promise<UpdateNotificationLog | null> {
  for (;;) {
    const candidate = await prisma.updateNotificationLog.findFirst({ where: dueWhere(now), orderBy: { createdAt: 'asc' } });
    if (!candidate) return null;
    const claim = await prisma.updateNotificationLog.updateMany({
      where: { id: candidate.id, status: candidate.status, updatedAt: candidate.updatedAt },
      data: { status: 'SENDING', attempts: { increment: 1 } },
    });
    if (claim.count === 1) return { ...candidate, status: 'SENDING', attempts: candidate.attempts + 1 };
    // Another worker won this row; look for the next one.
  }
}

type Outcome = 'sent' | 'failed' | 'skipped';

async function finish(row: UpdateNotificationLog, status: UpdateNotificationStatus, errorMessage: string | null): Promise<void> {
  // Guarded by status so a worker that was slow does not overwrite a row another worker already took over.
  await prisma.updateNotificationLog.updateMany({
    where: { id: row.id, status: 'SENDING' },
    data: { status, errorMessage, sentAt: status === 'SENT' ? new Date() : null },
  });
}

type ContentCache = Map<string, { at: number; content: EventContent | null }>;
const CONTENT_TTL_MS = 60 * 1000;

async function contentFor(eventKey: string, cache: ContentCache): Promise<EventContent | null> {
  const hit = cache.get(eventKey);
  if (hit && Date.now() - hit.at < CONTENT_TTL_MS) return hit.content;
  const content = await loadEventContent(eventKey);
  cache.set(eventKey, { at: Date.now(), content });
  return content;
}

/** Sends one claimed row. Never throws: every failure ends up on the row. */
export async function processClaimed(row: UpdateNotificationLog, cache: ContentCache = new Map()): Promise<Outcome> {
  try {
    const parsed = parseEventKey(row.eventKey);
    const content = await contentFor(row.eventKey, cache);
    if (!parsed || !content) {
      await finish(row, 'SKIPPED', 'The update is no longer available (unpublished, over or removed).');
      return 'skipped';
    }
    // Re-read the user NOW: they may have unsubscribed, been banned or deleted since the row was queued.
    const user = await prisma.user.findUnique({
      where: { id: row.userId },
      select: {
        name: true, email: true, status: true, isBanned: true, deletionRequestedAt: true, dataPurgedAt: true,
        emailUpdatesOptIn: true, preferredLocale: true,
      },
    });
    if (!user || !isEligibleRecipient(user)) {
      await finish(row, 'SKIPPED', 'Recipient is not subscribed or not eligible.');
      return 'skipped';
    }
    const mail = buildUpdateEmail({
      userId: row.userId,
      userName: user.name,
      locale: resolveUpdateLocale(user.preferredLocale),
      kind: KIND_BY_EVENT_TYPE[parsed.type],
      content,
      issuedAtMs: row.createdAt.getTime(),
    });
    await sendUpdateEmail({ to: user.email, ...mail, idempotencyKey: `${row.eventKey}:${row.userId}` });
    await finish(row, 'SENT', null);
    return 'sent';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[updateNotifications] ${row.eventKey} -> ${row.userId} failed (attempt ${row.attempts}): ${message}`);
    await finish(row, 'FAILED', message.slice(0, 500)).catch((writeError) =>
      console.error('[updateNotifications] could not record the failure:', writeError),
    );
    return 'failed';
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface DrainStats { sent: number; failed: number; skipped: number }

/** Works through everything that is due, one e-mail at a time with a pause between sends (rate limit). */
export async function processDue(options: { maxMs?: number } = {}): Promise<DrainStats> {
  const stats: DrainStats = { sent: 0, failed: 0, skipped: 0 };
  const started = Date.now();
  const cache: ContentCache = new Map();
  if (!canSendUpdateEmails()) {
    console.warn('[updateNotifications] RESEND_API_KEY is not set: update e-mails stay queued (PENDING) until it is.');
    return stats;
  }
  for (;;) {
    if (options.maxMs !== undefined && Date.now() - started > options.maxMs) break;
    const row = await claimNextDue();
    if (!row) break;
    const outcome = await processClaimed(row, cache);
    stats[outcome]++;
    // SKIPPED rows send nothing, so only real send attempts (failures too: they are often rate limits) wait.
    if (outcome !== 'skipped' && sendIntervalMs() > 0) await sleep(sendIntervalMs());
  }
  return stats;
}

/** Rows abandoned in SENDING that have used all their attempts will never be retried: close them as FAILED. */
export async function closeExhaustedRows(now: Date = new Date()): Promise<number> {
  const result = await prisma.updateNotificationLog.updateMany({
    where: { status: 'SENDING', attempts: { gte: MAX_ATTEMPTS }, updatedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
    data: { status: 'FAILED', errorMessage: 'The worker stopped while sending and all attempts were used.' },
  });
  return result.count;
}

export async function countDue(now: Date = new Date()): Promise<number> {
  return prisma.updateNotificationLog.count({ where: dueWhere(now) });
}
