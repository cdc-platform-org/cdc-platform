/**
 * Per-user daily usage ledger for Aia (avatar + language teacher): records what
 * each LLM / Azure Speech / Simli call consumed in AvatarUsageDaily, and
 * ENFORCES the daily limits from config/languageTeacher/limits.ts on the API.
 *
 * Counted things (TTS characters, practice rounds) are RESERVED before the
 * provider call with one conditional UPDATE, so two simultaneous requests can
 * never both squeeze under the same limit; the reservation is released if the
 * provider call fails. Things only known afterwards (LLM tokens, STT seconds)
 * are recorded after the call and checked against the cost cap BEFORE the next
 * one, so the cap can be overshot by at most one call. Video seconds are metered
 * by videoSessions.ts, which feeds the same row through recordUsage().
 *
 * Not here: price math (usageCost.ts), the Simli session lifecycle
 * (videoSessions.ts), HTTP status mapping (routes).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { LANGUAGE_TEACHER_LIMITS } from '../../config/languageTeacher';
import { UsageDelta, costOfDelta, microToUsd, usageDayKey, usdToMicro } from './usageCost';
import { reservedVideoCostMicro } from './videoReservations';
import { dailyCostCapMicroFor, videoLimitSecondsFor } from './planDailyCap';

export type LimitCode = 'VIDEO_LIMIT' | 'VIDEO_BUSY' | 'TTS_LIMIT' | 'ROUNDS_LIMIT' | 'COST_CAP';

const LIMIT_MESSAGES: Record<LimitCode, string> = {
  VIDEO_LIMIT: 'Daily live-video minutes are used up.',
  VIDEO_BUSY: 'The previous video session is still closing. Try again in a moment.',
  TTS_LIMIT: 'Daily voice characters are used up.',
  ROUNDS_LIMIT: 'Daily practice rounds are used up.',
  COST_CAP: 'The daily usage budget is reached.',
};

/**
 * A daily limit was hit. `suggest` tells the UI what to offer instead:
 * 'light' = keep going with audio only (no video), 'text' = keep going without
 * any paid speech, null = nothing paid is left today.
 */
export class LimitError extends Error {
  readonly status = 429;
  readonly code: LimitCode;
  readonly suggest: 'light' | 'text' | null;
  constructor(code: LimitCode) {
    super(LIMIT_MESSAGES[code]);
    this.name = 'LimitError';
    this.code = code;
    // VIDEO_BUSY is temporary (a reservation of an earlier token is still running out): voice now, video again shortly.
    this.suggest = code === 'VIDEO_LIMIT' || code === 'VIDEO_BUSY' ? 'light' : code === 'ROUNDS_LIMIT' ? null : 'text';
  }
}

export interface UsageSnapshot {
  day: string;
  usage: { llmPromptTokens: number; llmCompletionTokens: number; ttsChars: number; sttSeconds: number; videoSeconds: number; practiceRounds: number };
  costUsd: { llm: number; speech: number; video: number; total: number };
  limits: { videoSeconds: number; ttsChars: number; practiceRounds: number; maxCostUsd: number };
  remaining: { videoSeconds: number; ttsChars: number; practiceRounds: number; costUsd: number };
}

export const videoLimitSeconds = (): number => LANGUAGE_TEACHER_LIMITS.dailyVideoMinutes * 60;
export const costCapMicro = (): number => usdToMicro(LANGUAGE_TEACHER_LIMITS.maxDailyCostUsdPerUser);

const round6 = (n: number): number => Math.round(n * 1_000_000) / 1_000_000;

/** The atomic-increment payload for one usage delta (negative sign = give it back). */
export function incrementData(delta: UsageDelta, sign: 1 | -1 = 1): Prisma.AvatarUsageDailyUpdateManyMutationInput {
  const cost = costOfDelta(delta);
  const inc = (n: number | undefined) => ({ increment: sign * (n ?? 0) });
  return {
    llmPromptTokens: inc(delta.llmPromptTokens),
    llmCompletionTokens: inc(delta.llmCompletionTokens),
    llmCostMicroUsd: inc(cost.llm),
    ttsChars: inc(delta.ttsChars),
    sttSeconds: inc(delta.sttSeconds),
    speechCostMicroUsd: inc(cost.speech),
    videoSeconds: inc(delta.videoSeconds),
    videoCostMicroUsd: inc(cost.video),
    practiceRounds: inc(delta.practiceRounds),
    totalCostMicroUsd: inc(cost.total),
  };
}

// First request of the day creates the row; two racing first requests can both
// try, so a unique-violation just means "someone else made it".
export async function ensureRow(userId: string, day: Date): Promise<void> {
  try {
    await prisma.avatarUsageDaily.upsert({ where: { userId_day: { userId, day } }, create: { userId, day }, update: {} });
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
  }
}

/** Adds what a finished call consumed (atomic increments, never read-modify-write). */
export async function recordUsage(userId: string, delta: UsageDelta, now: Date = new Date()): Promise<void> {
  const day = usageDayKey(now);
  await ensureRow(userId, day);
  await prisma.avatarUsageDaily.updateMany({ where: { userId, day }, data: incrementData(delta) });
}

/** Today's raw counters (null before the first paid call of the day). */
export function getDailyRow(userId: string, now: Date = new Date()) {
  return prisma.avatarUsageDaily.findUnique({ where: { userId_day: { userId, day: usageDayKey(now) } } });
}

export async function getUsageSnapshot(userId: string, now: Date = new Date()): Promise<UsageSnapshot> {
  const day = usageDayKey(now);
  const row = await getDailyRow(userId, now);
  const L = LANGUAGE_TEACHER_LIMITS;
  // The daily budget follows the learner's pass (planDailyCap.ts); without a pass it is the platform default.
  const [capMicro, videoLimit] = await Promise.all([dailyCostCapMicroFor(userId, now), videoLimitSecondsFor(userId, now)]);
  const used = {
    llmPromptTokens: row?.llmPromptTokens ?? 0,
    llmCompletionTokens: row?.llmCompletionTokens ?? 0,
    ttsChars: row?.ttsChars ?? 0,
    sttSeconds: row?.sttSeconds ?? 0,
    videoSeconds: row?.videoSeconds ?? 0,
    practiceRounds: row?.practiceRounds ?? 0,
  };
  const totalMicro = row?.totalCostMicroUsd ?? 0;
  return {
    day: day.toISOString().slice(0, 10),
    usage: used,
    costUsd: {
      llm: round6(microToUsd(row?.llmCostMicroUsd ?? 0)),
      speech: round6(microToUsd(row?.speechCostMicroUsd ?? 0)),
      video: round6(microToUsd(row?.videoCostMicroUsd ?? 0)),
      total: round6(microToUsd(totalMicro)),
    },
    limits: { videoSeconds: videoLimit, ttsChars: L.dailyTtsChars, practiceRounds: L.dailyPracticeRounds, maxCostUsd: round6(microToUsd(capMicro)) },
    remaining: {
      videoSeconds: Math.max(0, videoLimit - used.videoSeconds),
      ttsChars: Math.max(0, L.dailyTtsChars - used.ttsChars),
      practiceRounds: Math.max(0, L.dailyPracticeRounds - used.practiceRounds),
      costUsd: Math.max(0, round6(microToUsd(capMicro - totalMicro))),
    },
  };
}

/**
 * Throws COST_CAP when today's combined cost - counting video seconds that are
 * promised but not booked yet (videoReservations.ts) - reached maxDailyCostUsdPerUser.
 */
export async function assertUnderCostCap(userId: string, now: Date = new Date()): Promise<void> {
  const row = await prisma.avatarUsageDaily.findUnique({ where: { userId_day: { userId, day: usageDayKey(now) } }, select: { totalCostMicroUsd: true } });
  if ((row?.totalCostMicroUsd ?? 0) + (await reservedVideoCostMicro(userId, now)) >= (await dailyCostCapMicroFor(userId, now))) throw new LimitError('COST_CAP');
}

type Release = () => Promise<void>;

// One conditional UPDATE: it only applies when the guard still holds, which is
// what makes the limit race-free. count 0 = the guard failed; re-read the row
// to tell the user WHICH limit it was.
async function reserve(userId: string, delta: UsageDelta, guard: Prisma.AvatarUsageDailyWhereInput, limitCode: LimitCode): Promise<Release> {
  const day = usageDayKey();
  await ensureRow(userId, day);
  // Money already promised to a video token the user holds counts against the cap too.
  const headroom = (await dailyCostCapMicroFor(userId)) - (await reservedVideoCostMicro(userId));
  const result = await prisma.avatarUsageDaily.updateMany({
    where: { userId, day, totalCostMicroUsd: { lt: headroom }, ...guard },
    data: incrementData(delta),
  });
  if (result.count === 0) {
    const row = await prisma.avatarUsageDaily.findUnique({ where: { userId_day: { userId, day } }, select: { totalCostMicroUsd: true } });
    throw new LimitError((row?.totalCostMicroUsd ?? 0) >= headroom ? 'COST_CAP' : limitCode);
  }
  return async () => {
    await prisma.avatarUsageDaily.updateMany({ where: { userId, day }, data: incrementData(delta, -1) });
  };
}

/** Reserves `chars` of today's TTS budget; call the returned release() if synthesis fails. */
export function reserveTtsChars(userId: string, chars: number): Promise<Release> {
  const limit = LANGUAGE_TEACHER_LIMITS.dailyTtsChars;
  return reserve(userId, { ttsChars: chars }, { ttsChars: { lte: limit - chars } }, 'TTS_LIMIT');
}

/** Reserves one practice round; call the returned release() if the LLM call fails. */
export function reservePracticeRound(userId: string): Promise<Release> {
  return reserve(userId, { practiceRounds: 1 }, { practiceRounds: { lt: LANGUAGE_TEACHER_LIMITS.dailyPracticeRounds } }, 'ROUNDS_LIMIT');
}
