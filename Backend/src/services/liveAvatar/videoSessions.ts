/**
 * Simli video-session metering. Turns "the avatar was streaming" into real
 * active SECONDS on the server clock (never a number the browser claims) and
 * feeds them to the daily ledger, so the video limit and the USD cost are exact.
 *
 * Lifecycle: startVideoSession (checks the limits, reserves capacity, returns
 * the max length the Simli token may have) -> heartbeat every few seconds while
 * the stream is open -> endVideoSession. The browser's word is never enough to
 * give time back: a session that goes silent without an end is settled as
 * "stale" and billed its whole token, and after an end the unused part of the
 * token stays reserved until the provider would have cut it off anyway. So a
 * client that keeps streaming on a token it claims to have closed cannot get
 * beyond the daily limit. (The honest browser also reports an end on
 * pagehide, so closing a tab does not cost the whole token.)
 *
 * Not here: minting the Simli token (simliSession.ts), the HTTP layer (routes/liveAvatar.ts).
 */
import { prisma } from '../../lib/prisma';
import { LANGUAGE_TEACHER_LIMITS as L } from '../../config/languageTeacher';
import { LimitCode, LimitError, costCapMicro, ensureRow, getDailyRow, incrementData, videoLimitSeconds } from './usageLedger';
import { usageDayKey, videoMicroPerSecond } from './usageCost';

// A Simli token's maxSessionLength starts counting when the browser connects, a little after we mint it.
const PROVIDER_START_GRACE_SECONDS = 60;

/** Below this a session is not worth opening (token + WebRTC set-up alone take longer). */
export const MIN_VIDEO_SESSION_SECONDS = 20;

export type VideoEndReason = 'idle' | 'tab_change' | 'user' | 'limit' | 'error' | 'stale';
export const VIDEO_END_REASONS: readonly VideoEndReason[] = ['idle', 'tab_change', 'user', 'limit', 'error', 'stale'];

// A client that is alive heartbeats every videoHeartbeatSeconds; allow some
// slack for throttled background tabs before declaring the session dead.
const STALE_AFTER_MS = (L.videoIdleSeconds + 2 * L.videoHeartbeatSeconds) * 1000;

export class VideoSessionNotFoundError extends Error {
  readonly status = 404;
  constructor() {
    super('Video session not found.');
    this.name = 'VideoSessionNotFoundError';
  }
}

/**
 * Video seconds a session may still stream that are not counted yet. An open
 * session holds all of its unused token; one the browser ended early holds only
 * what is left of the token's lifetime (after that the provider cuts it off).
 */
export function reservedSeconds(s: { startedAt: Date; maxSeconds: number; countedSeconds: number; endedAt: Date | null }, now: Date): number {
  const unused = Math.max(0, s.maxSeconds - s.countedSeconds);
  if (!s.endedAt) return unused;
  const lifetimeLeft = Math.ceil((s.startedAt.getTime() + (s.maxSeconds + PROVIDER_START_GRACE_SECONDS) * 1000 - now.getTime()) / 1000);
  return Math.max(0, Math.min(unused, lifetimeLeft));
}

export interface StartedVideoSession {
  sessionId: string;
  /** The maxSessionLength the Simli token must be minted with. */
  maxSeconds: number;
}

/**
 * Checks the daily video limit and the cost cap, then reserves a session.
 * Capacity of still-open sessions stays reserved until they end, so several
 * tabs cannot together exceed the daily minutes.
 */
export async function startVideoSession(userId: string, now: Date = new Date()): Promise<StartedVideoSession> {
  // Settling needs no lock (it is compare-and-set), so it runs before the transaction.
  await settleStaleSessions(userId, now);
  // The lock serialises concurrent starts of one user (two tabs, double click): the second waits until the first
  // session row is committed, then sees its reservation. EVERY query inside runs on `tx`, so a start holds exactly
  // one pool connection and a burst of starts cannot starve the pool.
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`avatar-video:${userId}`}))`;

      const row = await tx.avatarUsageDaily.findUnique({ where: { userId_day: { userId, day: usageDayKey(now) } } });
      // Every token still inside its provider-side lifetime (start + maxSeconds) keeps capacity reserved, open or
      // "ended": an end the browser claims is not proof that Simli stopped streaming a token the browser still holds.
      const recent = await tx.avatarVideoSession.findMany({
        where: { userId, startedAt: { gt: new Date(now.getTime() - (L.videoMaxSessionSeconds + PROVIDER_START_GRACE_SECONDS) * 1000) } },
        select: { startedAt: true, maxSeconds: true, countedSeconds: true, endedAt: true },
      });
      const reserved = recent.reduce((sum, s) => sum + reservedSeconds(s, now), 0);

      const byLimit = videoLimitSeconds() - (row?.videoSeconds ?? 0) - reserved;
      const costLeftNow = costCapMicro() - (row?.totalCostMicroUsd ?? 0);
      if (costLeftNow <= 0) throw new LimitError('COST_CAP');
      // Reserved seconds are money that may still be spent: subtract them too, or several tabs overshoot the cap.
      const byCost = Math.floor(costLeftNow / videoMicroPerSecond()) - reserved;

      const maxSeconds = Math.min(L.videoMaxSessionSeconds, byLimit, byCost);
      if (maxSeconds < MIN_VIDEO_SESSION_SECONDS) throw new LimitError(byLimit < MIN_VIDEO_SESSION_SECONDS ? 'VIDEO_LIMIT' : 'COST_CAP');

      const session = await tx.avatarVideoSession.create({ data: { userId, startedAt: now, lastHeartbeatAt: now, maxSeconds } });
      return { sessionId: session.id, maxSeconds };
    },
    { timeout: 10_000 }
  );
}

type SessionRow = NonNullable<Awaited<ReturnType<typeof prisma.avatarVideoSession.findFirst>>>;

/**
 * Brings one session's counted seconds up to date and (when it is over, stale
 * or capped) closes it. Compare-and-set on countedSeconds makes concurrent
 * calls (heartbeat racing end) add each second exactly once.
 */
async function accrue(session: SessionRow, now: Date, opts: { touch?: boolean; end?: VideoEndReason }): Promise<{ ended: boolean }> {
  if (session.endedAt) return { ended: true };

  const startMs = session.startedAt.getTime();
  const capMs = startMs + session.maxSeconds * 1000;
  const stale = now.getTime() - session.lastHeartbeatAt.getTime() > STALE_AFTER_MS;

  let upToMs = Math.min(now.getTime(), capMs);
  let reason: VideoEndReason | undefined = opts.end;
  if (stale) {
    // The browser went silent and never said it hung up. We cannot know the stream stopped (a modified client
    // could keep streaming on the token it holds), so the whole token is billed: it is the most the provider can
    // deliver, and refunding anything here would let "never send a heartbeat" stream for free.
    upToMs = capMs;
    reason = reason ?? 'stale';
  }
  if (!reason && now.getTime() >= capMs) reason = 'limit';

  const ending = reason !== undefined;
  const elapsed = (upToMs - startMs) / 1000;
  const target = Math.min(session.maxSeconds, Math.max(session.countedSeconds, ending ? Math.ceil(elapsed) : Math.floor(elapsed)));

  // The session's counter and the daily ledger move in ONE transaction: a crash between the two must not
  // leave seconds counted on the session but missing from the daily limit. They are booked on the day they were
  // used (a tab that died at 23:59 and is settled tomorrow must not eat tomorrow's budget).
  const delta = target - session.countedSeconds;
  const usedAt = new Date(Math.min(upToMs, now.getTime()));
  const day = usageDayKey(usedAt);
  if (delta > 0) await ensureRow(session.userId, day);
  const swapped = await prisma.$transaction(async (tx) => {
    const result = await tx.avatarVideoSession.updateMany({
      where: { id: session.id, endedAt: null, countedSeconds: session.countedSeconds },
      data: { countedSeconds: target, ...(opts.touch && !ending ? { lastHeartbeatAt: now } : {}), ...(ending ? { endedAt: now, endReason: reason } : {}) },
    });
    if (result.count === 1 && delta > 0) {
      await tx.avatarUsageDaily.updateMany({ where: { userId: session.userId, day }, data: incrementData({ videoSeconds: delta }) });
    }
    return result.count === 1;
  });
  if (!swapped) {
    const fresh = await prisma.avatarVideoSession.findUnique({ where: { id: session.id }, select: { endedAt: true } });
    return { ended: Boolean(fresh?.endedAt) };
  }
  return { ended: ending };
}

export async function settleStaleSessions(userId: string, now: Date = new Date()): Promise<void> {
  const stale = await prisma.avatarVideoSession.findMany({ where: { userId, endedAt: null, lastHeartbeatAt: { lt: new Date(now.getTime() - STALE_AFTER_MS) } } });
  for (const session of stale) await accrue(session, now, {});
}

/**
 * For a session whose Simli token was never minted (the provider call failed):
 * nothing can be streaming, so nothing stays reserved or billed.
 */
export async function discardVideoSession(userId: string, sessionId: string): Promise<void> {
  await prisma.avatarVideoSession.deleteMany({ where: { id: sessionId, userId, countedSeconds: 0 } });
}

const findOwned = (userId: string, sessionId: string) => prisma.avatarVideoSession.findFirst({ where: { id: sessionId, userId } });

export interface HeartbeatResult {
  /** Non-null = the browser must hang up now. */
  stop: LimitCode | 'ended' | null;
  remainingVideoSeconds: number;
}

export async function heartbeatVideoSession(userId: string, sessionId: string, now: Date = new Date()): Promise<HeartbeatResult> {
  const session = await findOwned(userId, sessionId);
  if (!session) throw new VideoSessionNotFoundError();
  const { ended } = await accrue(session, now, { touch: true });

  const row = await getDailyRow(userId, now);
  const remainingVideoSeconds = Math.max(0, videoLimitSeconds() - (row?.videoSeconds ?? 0));
  let stop: HeartbeatResult['stop'] = null;
  if (ended) stop = 'ended';
  else if (remainingVideoSeconds <= 0) stop = 'VIDEO_LIMIT';
  else if ((row?.totalCostMicroUsd ?? 0) >= costCapMicro()) stop = 'COST_CAP';
  return { stop, remainingVideoSeconds };
}

/** Idempotent: ending an already-ended session is a no-op. */
export async function endVideoSession(userId: string, sessionId: string, reason: VideoEndReason, now: Date = new Date()): Promise<void> {
  // A heartbeat that is already in flight can win the compare-and-set; re-read and try again so the end is never lost.
  for (let attempt = 0; attempt < 4; attempt++) {
    const session = await findOwned(userId, sessionId);
    if (!session) throw new VideoSessionNotFoundError();
    if ((await accrue(session, now, { end: reason })).ended) return;
  }
}
