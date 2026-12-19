/**
 * Course Mentor Agent — weak-spot tracking per student and topic.
 * Exports: MASTERY_BAR, MASTERED_STREAK, masteryStatus, nextMastery, recordTopicAttempt, MasteryStatus.
 *
 * Every graded answer updates one row per (student, topic). A topic is WEAK while the latest answer was below the
 * mastery bar (80), PRACTICING after a failure once the student is back above the bar but has not yet done it twice
 * in a row, and MASTERED after two good answers in a row (or when it was never failed). Deterministic arithmetic
 * only: the model writes the practice, it never decides what counts as mastered.
 */
import { prisma } from '../../lib/prisma';

export const MASTERY_BAR = 80;
export const MASTERED_STREAK = 2;
export type MasteryStatus = 'WEAK' | 'PRACTICING' | 'MASTERED';

export interface MasteryCounters { attempts: number; failures: number; streak: number; lastScore: number | null }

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

// Normalises a model- or lesson-supplied topic tag into a short stable key.
export function cleanTopic(raw: string | null | undefined, fallback: string): string {
  // Backticks are dropped: the prompts ask for `HTML`-style code marks in prose, and a topic written once with and once without
  // them must stay ONE mastery key (prompts/writingStyle.ts keeps topics plain; this is the guard if a model adds them anyway).
  const t = (raw ?? '').replace(/`/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return t || fallback.replace(/\s+/g, ' ').trim().slice(0, 120) || 'general';
}

export async function recordTopicAttempt(enrollmentId: string, topic: string, score: number): Promise<{ topic: string; status: MasteryStatus; streak: number }> {
  const prev = await prisma.mentorTopicMastery.findUnique({ where: { enrollmentId_topic: { enrollmentId, topic } } });
  const next = nextMastery(prev, score);
  await prisma.mentorTopicMastery.upsert({
    where: { enrollmentId_topic: { enrollmentId, topic } },
    create: { enrollmentId, topic, ...next },
    update: next,
  });
  return { topic, status: masteryStatus(next), streak: next.streak };
}
