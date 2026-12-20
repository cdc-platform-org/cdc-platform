/**
 * Pure helpers of the Mastery Drill and the group final exam UI (DrillQuestionCard, DrillPanel, WeakTopicsGate, the exam
 * page), kept apart so they can be unit-tested. Every index here is a DISPLAY index (the order the server showed); the
 * server maps it back to the key. Data shapes: src/services/courseMentorDrillService.ts.
 * Test: node --test src/components/tools/courseMentor/learn/drill/__tests__/drillLib.test.ts
 */
import type { DrillAnswer, DrillQuestion, ExamBlock } from '../../../../../services/courseMentorDrillService';

/** The starting answer of a question: nothing chosen, the items in the shown order, no pair matched. */
export function emptyAnswer(q: Pick<DrillQuestion, 'type' | 'items' | 'left'>): DrillAnswer {
  if (q.type === 'FILL_BLANK') return { text: '' };
  if (q.type === 'ORDERING') return { order: (q.items ?? []).map((_, i) => i) };
  if (q.type === 'MATCHING') return { pairs: (q.left ?? []).map(() => -1) };
  return {};
}

/** Can the answer be sent? (A wrong answer is fine; a half-filled one is not.) */
export function isComplete(q: Pick<DrillQuestion, 'type' | 'options' | 'items' | 'left' | 'right'>, a: DrillAnswer | undefined): boolean {
  if (!a) return false;
  switch (q.type) {
    case 'MCQ':
    case 'TRUE_FALSE':
      return Number.isInteger(a.choice) && (a.choice as number) >= 0 && (a.choice as number) < (q.options?.length ?? 2);
    case 'FILL_BLANK':
      return !!a.text && a.text.trim().length > 0;
    case 'ORDERING': {
      const n = q.items?.length ?? 0;
      return !!a.order && a.order.length === n && new Set(a.order).size === n;
    }
    case 'MATCHING': {
      const pairs = a.pairs ?? [];
      const used = pairs.filter((p) => p >= 0);
      return pairs.length === (q.left?.length ?? 0) && used.length === pairs.length && new Set(used).size === used.length && used.every((p) => p < (q.right?.length ?? 0));
    }
    default:
      return false;
  }
}

/** Moves one entry of an ordering up (-1) or down (+1); out of range = unchanged. */
export function moveItem(order: number[], index: number, step: -1 | 1): number[] {
  const to = index + step;
  if (index < 0 || index >= order.length || to < 0 || to >= order.length) return order;
  const next = [...order];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Matches left `left` to right `right`; a right entry already used by another left is freed there (one to one). */
export function setPair(pairs: number[], left: number, right: number): number[] {
  return pairs.map((p, i) => (i === left ? right : p === right && right >= 0 ? -1 : p));
}

/** An answer in words (for "the right answer was ..."); display indexes into the question as shown. */
export function answerLabel(q: Pick<DrillQuestion, 'type' | 'options' | 'items' | 'left' | 'right'>, a: DrillAnswer | null): string {
  if (!a) return '';
  if (q.type === 'FILL_BLANK') return a.text ?? '';
  if (q.type === 'MCQ' || q.type === 'TRUE_FALSE') return q.options?.[a.choice ?? -1] ?? '';
  if (q.type === 'ORDERING') return (a.order ?? []).map((i) => q.items?.[i] ?? '?').join(' → ');
  return (a.pairs ?? []).map((r, l) => `${q.left?.[l] ?? '?'} — ${q.right?.[r] ?? '?'}`).join('; ');
}

/** "2 of 3 in a row": how far a topic is on its way to mastered (never past the goal). */
export function streakProgress(t: { streak: number; requiredStreak: number }): { done: number; goal: number } {
  const goal = Math.max(1, t.requiredStreak);
  return { done: Math.max(0, Math.min(goal, t.streak)), goal };
}

/** mm:ss for a countdown (never negative). */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** The server said the drill / exam is switched off (MENTOR_DRILL_ENABLED): the page simply hides those blocks. */
export function isDrillDisabled(err: unknown): boolean {
  const res = (err as { response?: { status?: number; data?: { code?: string } } })?.response;
  return res?.status === 404 && res.data?.code === 'DRILL_DISABLED';
}

/** The answer sheet: only questions that have a complete answer are sent (the rest count as wrong on the server). */
export function examSheet(questions: DrillQuestion[], answers: Record<string, DrillAnswer>): { itemId: string; answer: DrillAnswer }[] {
  return questions.filter((q) => isComplete(q, answers[q.itemId])).map((q) => ({ itemId: q.itemId, answer: answers[q.itemId] }));
}

/** Translation key (courseMentor namespace) of why the exam cannot start, with its values. */
export function examBlockText(block: ExamBlock): { key: string; values: Record<string, string | number> } {
  switch (block.code) {
    case 'LESSONS': return { key: 'learn.exam.block.LESSONS', values: { done: block.done, total: block.total } };
    case 'NOT_ENOUGH_QUESTIONS': return { key: 'learn.exam.block.NOT_ENOUGH_QUESTIONS', values: { available: block.available, needed: block.needed } };
    case 'COOLDOWN': return { key: 'learn.exam.block.COOLDOWN', values: { date: block.retryAt } };
    default: return { key: `learn.exam.block.${block.code}`, values: {} };
  }
}
