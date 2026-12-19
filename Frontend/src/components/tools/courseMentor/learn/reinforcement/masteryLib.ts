/**
 * Pure helpers of the weak-points & mastery loop UI (ReinforcementPanel.tsx, MasteryBars.tsx, the teacher's student report),
 * kept apart so they can be unit-tested. Data comes from Backend services/courseMentorAgent/reinforcementService.ts.
 * MASTERY_BAR mirrors Backend topicMastery.ts (a score at or above it is a good answer).
 * Test: node --test src/components/tools/courseMentor/learn/reinforcement/__tests__/masteryLib.test.ts
 */

export const MASTERY_BAR = 80;

export type Status = 'WEAK' | 'PRACTICING' | 'MASTERED';
interface TopicLike { status: Status; everWeak: boolean; firstScore: number | null; currentScore: number | null }

/** The reinforcement queue: topics still under the bar or not yet confirmed (two good answers in a row). */
export function queueOf<T extends TopicLike>(topics: T[]): T[] {
  return topics.filter((t) => t.status !== 'MASTERED');
}

/** Topics the learner got wrong once and has mastered since: the "improvement" list. */
export function improvedOf<T extends TopicLike>(topics: T[]): T[] {
  return topics.filter((t) => t.everWeak && t.status === 'MASTERED');
}

/** Points gained from the first answer to now (null when either side is missing). */
export function scoreDelta(first: number | null, current: number | null): number | null {
  if (first === null || current === null) return null;
  return Math.round(current - first);
}

/** A width for a 0-100 bar; a 0 score still gets a sliver so the bar is visible. */
export function barPercent(score: number | null): number {
  if (score === null || !Number.isFinite(score)) return 0;
  return Math.max(2, Math.min(100, Math.round(score)));
}

export const STATUS_TONE: Record<Status, string> = {
  WEAK: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  PRACTICING: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  MASTERED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
};

/** A wrong graded answer: the card shows "added to your reinforcement list". */
export function joinedQueue(score: number | null, weakSpot: { status: Status } | undefined): boolean {
  return !!weakSpot && score !== null && score < MASTERY_BAR;
}
