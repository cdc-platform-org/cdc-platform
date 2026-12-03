/**
 * Video seconds that are PROMISED but not counted yet: the unused part of every
 * Simli token the user holds. The browser's "I am done" is not proof the
 * provider stopped streaming a token the browser still holds, so those seconds
 * stay reserved - against the daily video limit (videoSessions.startVideoSession)
 * and against the cost cap (usageLedger) - until the provider would have cut the
 * token off anyway. Pure maths + one read; the session lifecycle is in videoSessions.ts.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { LANGUAGE_TEACHER_LIMITS as L } from '../../config/languageTeacher/limits';
import { videoMicroPerSecond } from './usageCost';

// A Simli token's maxSessionLength starts counting when the browser connects, a little after we mint it.
export const PROVIDER_START_GRACE_SECONDS = 60;

export interface ReservableSession {
  startedAt: Date;
  maxSeconds: number;
  countedSeconds: number;
  endedAt: Date | null;
}

/**
 * Seconds one session may still stream that are not counted yet. An open
 * session holds all of its unused token; one the browser ended early holds only
 * what is left of the token's lifetime (after that the provider cuts it off).
 */
export function reservedSeconds(s: ReservableSession, now: Date): number {
  const unused = Math.max(0, s.maxSeconds - s.countedSeconds);
  if (!s.endedAt) return unused;
  const lifetimeLeft = Math.ceil((s.startedAt.getTime() + (s.maxSeconds + PROVIDER_START_GRACE_SECONDS) * 1000 - now.getTime()) / 1000);
  return Math.max(0, Math.min(unused, lifetimeLeft));
}

type SessionReader = Pick<Prisma.TransactionClient, 'avatarVideoSession'>;

/** Sessions that can still be inside their token lifetime (the only ones that can hold a reservation). */
export function recentSessions(client: SessionReader, userId: string, now: Date) {
  return client.avatarVideoSession.findMany({
    where: { userId, startedAt: { gt: new Date(now.getTime() - (L.videoMaxSessionSeconds + PROVIDER_START_GRACE_SECONDS) * 1000) } },
    select: { startedAt: true, maxSeconds: true, countedSeconds: true, endedAt: true },
  });
}

export async function reservedVideoSeconds(userId: string, now: Date = new Date(), client: SessionReader = prisma): Promise<number> {
  const sessions = await recentSessions(client, userId, now);
  return sessions.reduce((sum, s) => sum + reservedSeconds(s, now), 0);
}

/** The money those reserved seconds may still cost. */
export async function reservedVideoCostMicro(userId: string, now: Date = new Date()): Promise<number> {
  return Math.ceil((await reservedVideoSeconds(userId, now)) * videoMicroPerSecond());
}
