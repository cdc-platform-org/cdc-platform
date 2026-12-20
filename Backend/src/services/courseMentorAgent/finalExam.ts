/**
 * Group final exam — the pure rules: which questions an attempt gets, grading, the timer, when an attempt may start, and
 * the Focus Guard state of one attempt. No database, no model, no clock of its own (the caller passes `now`).
 * I/O lives in finalExamService.ts; the questions come from the shared lesson banks (drillBank.ts), graded with the same
 * code as the drill (drillEngine.ts). docs/DETERMINISTIC_FIRST.md §2: exam gates and closed-answer grading are code.
 * Exports: FINAL_EXAM, ExamPoolItem, pickExamItems, ExamQuestionKey, gradeExam, examTiming, StartBlock, startBlock,
 * ExamGuardAggregates, examGuardState.
 */
import { gradeAnswer, seededPermutation, toOriginalAnswer, type DrillAnswer, type DrillItemType, type DrillKey } from './drillEngine';
import { stateFromAggregates, type ProctoringState } from '../courseProctoring/state';

export const FINAL_EXAM = {
  /** Questions per attempt when the banks have that many. */
  questions: 20,
  /** Fewer usable questions than this = the exam is not ready yet (more lesson banks are written first). */
  minQuestions: 8,
  minutes: 30,
  passPct: 70,
  /** Focus Guard warnings before the attempt is flagged for the teacher (the timer keeps running, as in the catalog exam). */
  maxWarnings: 3,
  /** A failed attempt can be retaken after this wait. A passed exam is not retaken. */
  retakeHours: 24,
  /** An answer sheet arriving this long after the deadline still counts (slow network, auto-submit at 00:00). */
  graceMs: 60_000,
} as const;

export interface ExamPoolItem { id: string; topic: string; examOnly: boolean }

/**
 * Up to `n` questions spread evenly over the topics: one per topic per round, exam-only questions first inside a topic
 * (the drill never showed them), topics and questions in a seeded order, the final list shuffled too. The same seed gives
 * the same exam; another attempt (another seed) gets another selection wherever the bank has more than enough.
 */
export function pickExamItems(pool: ExamPoolItem[], n: number, seed: string): string[] {
  const byTopic = new Map<string, ExamPoolItem[]>();
  for (const item of pool) byTopic.set(item.topic, [...(byTopic.get(item.topic) ?? []), item]);
  const topics = [...byTopic.keys()].sort();
  const topicOrder = seededPermutation(topics.length, `${seed}:topics`).map((i) => topics[i]);
  const queues = topicOrder.map((topic) => {
    const list = [...byTopic.get(topic)!].sort((a, b) => a.id.localeCompare(b.id));
    const shuffled = seededPermutation(list.length, `${seed}:${topic}`).map((i) => list[i]);
    return [...shuffled.filter((i) => i.examOnly), ...shuffled.filter((i) => !i.examOnly)];
  });
  const picked: string[] = [];
  for (let round = 0; picked.length < n && queues.some((q) => q.length > round); round++) {
    for (const queue of queues) {
      if (picked.length >= n) break;
      if (queue[round]) picked.push(queue[round].id);
    }
  }
  return seededPermutation(picked.length, `${seed}:order`).map((i) => picked[i]);
}

export interface ExamQuestionKey { itemId: string; topic: string; type: DrillItemType; key: DrillKey; shownOrder: number[] }

/**
 * Grades an answer sheet given in DISPLAY indexes. A missing, malformed or out-of-range answer is simply wrong (never an
 * error: the sheet is graded as a whole). Returns the answers in stored indexes for the record, and a per-topic summary
 * that tells the learner where they stand without revealing any key.
 */
export function gradeExam(questions: ExamQuestionKey[], sheet: Map<string, DrillAnswer>) {
  const answers: Record<string, DrillAnswer | null> = {};
  const byTopic = new Map<string, { topic: string; correct: number; total: number }>();
  let correct = 0;
  for (const q of questions) {
    const given = sheet.get(q.itemId);
    const original = given ? toOriginalAnswer(q.type, q.shownOrder, given) : null;
    const ok = !!original && gradeAnswer(q.type, q.key, original);
    answers[q.itemId] = original;
    if (ok) correct += 1;
    const row = byTopic.get(q.topic) ?? { topic: q.topic, correct: 0, total: 0 };
    row.total += 1;
    if (ok) row.correct += 1;
    byTopic.set(q.topic, row);
  }
  const total = questions.length;
  const scorePct = total ? Math.round((correct / total) * 100) : 0;
  return { correct, total, scorePct, passed: total > 0 && scorePct >= FINAL_EXAM.passPct, answers, topics: [...byTopic.values()] };
}

/** Time left on the server clock; `expired` once the grace after the deadline is over. No deadline yet = rules not accepted. */
export function examTiming(deadlineAt: Date | null, now: Date): { remainingMs: number; expired: boolean } {
  if (!deadlineAt) return { remainingMs: FINAL_EXAM.minutes * 60_000, expired: false };
  const left = deadlineAt.getTime() - now.getTime();
  return { remainingMs: Math.max(0, left), expired: left < -FINAL_EXAM.graceMs };
}

export type StartBlock =
  | { code: 'WEAK_TOPICS' }
  | { code: 'LESSONS'; done: number; total: number }
  | { code: 'NOT_ENOUGH_QUESTIONS'; available: number; needed: number }
  | { code: 'PASSED' }
  | { code: 'COOLDOWN'; retryAt: Date }
  | { code: 'IN_PROGRESS'; attemptId: string };

/** Why an attempt cannot start now (null = it can). Checked in this order, so the page names the first thing to do. */
export function startBlock(input: {
  inProgressId: string | null;
  passed: boolean;
  lastFailedAt: Date | null;
  gateOpen: boolean;
  lessonsDone: number;
  lessonsTotal: number;
  available: number;
  now: Date;
}): StartBlock | null {
  if (input.inProgressId) return { code: 'IN_PROGRESS', attemptId: input.inProgressId };
  if (input.passed) return { code: 'PASSED' };
  if (input.lessonsTotal === 0 || input.lessonsDone < input.lessonsTotal) return { code: 'LESSONS', done: input.lessonsDone, total: input.lessonsTotal };
  if (!input.gateOpen) return { code: 'WEAK_TOPICS' };
  if (input.lastFailedAt) {
    const retryAt = new Date(input.lastFailedAt.getTime() + FINAL_EXAM.retakeHours * 3_600_000);
    if (retryAt > input.now) return { code: 'COOLDOWN', retryAt };
  }
  if (input.available < FINAL_EXAM.minQuestions) return { code: 'NOT_ENOUGH_QUESTIONS', available: input.available, needed: FINAL_EXAM.minQuestions };
  return null;
}

export interface ExamGuardAggregates { rulesAccepted: boolean; lastLimitAt: Date | null; flagged: number; warningsSinceLimit: number }

/** The Focus Guard state of one attempt, in the shape the browser already knows from the catalog guard (never paused). */
export function examGuardState(agg: ExamGuardAggregates, now: Date): ProctoringState {
  return stateFromAggregates(agg, { maxWarnings: FINAL_EXAM.maxWarnings, now, pausesLesson: false });
}
