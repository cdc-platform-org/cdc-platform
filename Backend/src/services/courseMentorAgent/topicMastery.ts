/**
 * Course Mentor Agent — weak-spot tracking per student and topic.
 * Exports: MASTERY_BAR, MASTERED_STREAK, masteryStatus, nextMastery, nextMasteryRecord, cleanTopic, snapTopic, recordTopicAttempt,
 * MasteryStatus, MasteryCounters, MasteryRecord.
 *
 * Every graded answer updates one row per (student, topic). A topic is WEAK while the latest answer was below the
 * mastery bar (80), PRACTICING after a failure once the student is back above the bar but has not yet done it twice
 * in a row, and MASTERED after two good answers in a row (or when it was never failed). Deterministic arithmetic
 * only: the model writes the practice, it never decides what counts as mastered.
 * The row also keeps the "before" of the weak-points loop (first score, when / in which lesson it was first failed) and the
 * time it was mastered; the full answer history lives in mentor_task_attempts (attemptHistory.ts).
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

export const MASTERY_BAR = 80;
export const MASTERED_STREAK = 2;
export type MasteryStatus = 'WEAK' | 'PRACTICING' | 'MASTERED';

export interface MasteryCounters { attempts: number; failures: number; streak: number; lastScore: number | null }
export interface MasteryRecord extends MasteryCounters {
  firstScore: number | null;
  bestScore: number | null;
  firstFailedAt: Date | null;
  sourceLessonId: string | null;
  masteredAt: Date | null;
  lastAttemptAt: Date | null;
}

export function masteryStatus(m: Pick<MasteryCounters, 'failures' | 'streak'>): MasteryStatus {
  if (m.streak === 0) return 'WEAK';
  if (m.failures > 0 && m.streak < MASTERED_STREAK) return 'PRACTICING';
  return 'MASTERED';
}

// Pure counter update for one graded answer.
export function nextMastery(prev: MasteryCounters | null, score: number): MasteryCounters {
  const good = score >= MASTERY_BAR;
  return {
    attempts: (prev?.attempts ?? 0) + 1,
    failures: (prev?.failures ?? 0) + (good ? 0 : 1),
    streak: good ? (prev?.streak ?? 0) + 1 : 0,
    lastScore: score,
  };
}

// Pure update of the whole row: the counters plus the before/after fields. A row created empty (attempts 0) counts as new.
// masteredAt is stamped only when a topic that had been failed becomes MASTERED, and is kept if the topic is failed again,
// so "mastered on ..." stays true history while the status shows where the learner stands now.
export function nextMasteryRecord(prev: MasteryRecord | null, score: number, at: { now: Date; lessonId: string }): MasteryRecord {
  const before = prev && prev.attempts > 0 ? prev : null;
  const counters = nextMastery(before, score);
  const failedNow = score < MASTERY_BAR;
  const wasMastered = before ? masteryStatus(before) === 'MASTERED' : false;
  const isMastered = masteryStatus(counters) === 'MASTERED';
  return {
    ...counters,
    firstScore: before?.firstScore ?? before?.lastScore ?? score,
    bestScore: Math.max(before?.bestScore ?? score, score),
    firstFailedAt: before?.firstFailedAt ?? (failedNow ? at.now : null),
    sourceLessonId: before?.sourceLessonId ?? (failedNow ? at.lessonId : null),
    masteredAt: isMastered && counters.failures > 0 && !wasMastered ? at.now : before?.masteredAt ?? null,
    lastAttemptAt: at.now,
  };
}

// Normalises a model- or lesson-supplied topic tag into a short stable key.
export function cleanTopic(raw: string | null | undefined, fallback: string): string {
  // Backticks are dropped: the prompts ask for `HTML`-style code marks in prose, and a topic written once with and once without
  // them must stay ONE mastery key (prompts/writingStyle.ts keeps topics plain; this is the guard if a model adds them anyway).
  const t = (raw ?? '').replace(/`/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return t || fallback.replace(/\s+/g, ' ').trim().slice(0, 120) || 'general';
}

const norm = (s: string) => s.toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim();

// The model is asked to copy one of the lesson's topics, but often adds or drops a word ("Variables" vs "Variables in Python").
// Two spellings would split one weak spot into two queue items, so a tag is snapped to the lesson topic it names: an exact match
// after normalising case and punctuation, else the ONE lesson topic that contains it or is contained in it. Anything else is kept
// as written (a wrong snap would put an answer on the wrong topic, which is worse than a second row).
export function snapTopic(raw: string | null | undefined, lessonTopics: string[], fallback: string): string {
  const cleaned = cleanTopic(raw, fallback);
  const want = norm(cleaned);
  if (!want || lessonTopics.length === 0) return cleaned;
  const topics = lessonTopics.map((t) => ({ t: cleanTopic(t, t), n: norm(t) })).filter((x) => x.n);
  const exact = topics.find((x) => x.n === want);
  if (exact) return exact.t;
  if (want.length < 4) return cleaned;
  const near = topics.filter((x) => x.n.length >= 4 && (x.n.includes(want) || want.includes(x.n)));
  return near.length === 1 ? near[0].t : cleaned;
}

type Tx = Prisma.TransactionClient;
interface LockedRow extends MasteryRecord { id: string }

// One graded answer -> the (student, topic) row, inside the caller's transaction. The row is created empty if missing and then
// locked (FOR UPDATE): two answers graded at the same moment (parallel submits) are applied one after the other instead of the
// second overwriting the first one's counters.
export async function recordTopicAttempt(
  enrollmentId: string,
  topic: string,
  score: number,
  lessonId: string,
  tx: Tx = prisma as unknown as Tx
): Promise<{ topic: string; status: MasteryStatus; streak: number; masteryId: string }> {
  await tx.$executeRaw`INSERT INTO "mentor_topic_mastery" ("id", "enrollmentId", "topic", "updatedAt") VALUES (${randomUUID()}, ${enrollmentId}, ${topic}, NOW()) ON CONFLICT ("enrollmentId", "topic") DO NOTHING`;
  const [row] = await tx.$queryRaw<LockedRow[]>`
    SELECT "id", "attempts", "failures", "streak", "lastScore", "firstScore", "bestScore", "firstFailedAt", "sourceLessonId", "masteredAt", "lastAttemptAt"
    FROM "mentor_topic_mastery" WHERE "enrollmentId" = ${enrollmentId} AND "topic" = ${topic} FOR UPDATE`;
  const next = nextMasteryRecord(row ?? null, score, { now: new Date(), lessonId });
  await tx.mentorTopicMastery.update({ where: { id: row.id }, data: next });
  return { topic, status: masteryStatus(next), streak: next.streak, masteryId: row.id };
}
