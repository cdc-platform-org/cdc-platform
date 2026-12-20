/**
 * Mastery Drill — the deterministic engine. It decides which question comes next, grades an answer, moves the Leitner box
 * and says whether the final exam is open. Pure functions only: no database, no model, no clock of its own (the caller
 * passes `now`). I/O lives in drillService.ts; the bank is written once per lesson by drillBank.ts.
 * Exports: DrillItemType, DRILL_ITEM_TYPES, DrillContent, DrillKey, BOX_INTERVAL_MS, RETRY_GAP, EXPLAIN_AFTER_WRONG, nextBox,
 * pickNext, normalizeAnswer, levenshtein, gradeAnswer, seededPermutation, shuffleOrder, presentContent, toOriginalAnswer, correctAnswerView,
 * examGate, wrongStreak, TopicState, CardState, ItemRef, RecentAnswer, PickResult, DrillAnswer, GateTopic.
 *
 * Why no model here: picking, grading and scheduling closed questions is arithmetic. docs/DETERMINISTIC_FIRST.md §2 forbids
 * a model call for it, and a learner must get the same grade for the same answer.
 */
import { createHash } from 'crypto';
import type { MasteryStatus } from './topicMastery';

export const DRILL_ITEM_TYPES = ['MCQ', 'TRUE_FALSE', 'FILL_BLANK', 'ORDERING', 'MATCHING'] as const;
export type DrillItemType = (typeof DRILL_ITEM_TYPES)[number];

/** What the learner sees. Never the key. */
export interface DrillContent { prompt: string; options?: string[]; items?: string[]; left?: string[]; right?: string[] }
/** Server only. correct: option index; accepted: FILL_BLANK answers; order: ORDERING item indexes in the right order;
 *  pairs: MATCHING right index for each left index. */
export interface DrillKey { correct?: number; accepted?: string[]; order?: number[]; pairs?: number[] }

// ---- Leitner ---------------------------------------------------------------------------------------------------------------

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Wait after an answer, by the box the card lands in. Box 1 = again in this session; box 5 = a week later. */
export const BOX_INTERVAL_MS: Record<number, number> = { 1: 0, 2: 10 * MIN, 3: DAY, 4: 3 * DAY, 5: 7 * DAY };
/** A missed topic comes back after this many other questions (when other weak topics have questions to ask). */
export const RETRY_GAP = 2;
/** "Explain it differently" opens after this many wrong answers in a row on one topic. */
export const EXPLAIN_AFTER_WRONG = 3;

export function nextBox(box: number, correct: boolean, now: Date): { box: number; dueAt: Date } {
  const next = correct ? Math.min(5, Math.max(1, box) + 1) : 1;
  return { box: next, dueAt: new Date(now.getTime() + BOX_INTERVAL_MS[next]) };
}

// ---- choosing the next question ------------------------------------------------------------------------------------------

export interface TopicState {
  topic: string;
  status: MasteryStatus | 'NOT_STARTED';
  masteryScore: number;
  firstFailedAt: Date | null;
  /** Questions already counted in the current streak: answering them again cannot advance it. */
  streakItemIds: string[];
}
export interface ItemRef { id: string; topic: string }
export interface CardState { itemId: string; box: number; dueAt: Date; lastShownAt: Date | null }
/** Most recent first. */
export interface RecentAnswer { itemId: string; topic: string; correct: boolean }
export type PickResult =
  | { kind: 'ITEM'; itemId: string; topic: string }
  | { kind: 'DONE' } // nothing left to practise
  | { kind: 'EXHAUSTED'; topics: string[] }; // weak topics whose bank has no question left to ask right now

const statusRank = (s: TopicState['status']) => (s === 'WEAK' ? 0 : s === 'PRACTICING' ? 1 : 2); // NOT_STARTED last

/**
 * Order: weak before practising before not-started topics; inside a group the lowest masteryScore first, then the topic that
 * was missed first. A topic missed in the last RETRY_GAP answers waits behind the others (interleaving: the learner meets
 * it again after a couple of other questions, not immediately). Inside a topic: a due card in the lowest box first, then a
 * question never seen, then the card due soonest. Never one of the last RETRY_GAP + 1 questions, never one already counted
 * in the current streak. `items` must be the drillable questions (ACTIVE, not examOnly) in a stable order.
 */
export function pickNext(input: { topics: TopicState[]; items: ItemRef[]; cards: Map<string, CardState>; recent: RecentAnswer[]; now: Date }): PickResult {
  const open = input.topics.filter((t) => t.status !== 'MASTERED');
  if (!open.length) return { kind: 'DONE' };
  const recentIds = new Set(input.recent.slice(0, RETRY_GAP + 1).map((r) => r.itemId));
  const cooling = new Set(input.recent.slice(0, RETRY_GAP).filter((r) => !r.correct).map((r) => r.topic));
  const ordered = [...open].sort((a, b) =>
    Number(cooling.has(a.topic)) - Number(cooling.has(b.topic))
    || statusRank(a.status) - statusRank(b.status)
    || a.masteryScore - b.masteryScore
    || (a.firstFailedAt?.getTime() ?? Infinity) - (b.firstFailedAt?.getTime() ?? Infinity)
    || a.topic.localeCompare(b.topic));

  const byTopic = new Map<string, ItemRef[]>();
  for (const item of input.items) byTopic.set(item.topic, [...(byTopic.get(item.topic) ?? []), item]);

  const exhausted: string[] = [];
  for (const topic of ordered) {
    const held = new Set(topic.streakItemIds.filter((k) => k.startsWith('item:')).map((k) => k.slice(5)));
    const candidates = (byTopic.get(topic.topic) ?? []).filter((i) => !recentIds.has(i.id) && !held.has(i.id));
    const pick = bestInTopic(candidates, input.cards, input.now);
    if (pick) return { kind: 'ITEM', itemId: pick.id, topic: topic.topic };
    exhausted.push(topic.topic);
  }
  return { kind: 'EXHAUSTED', topics: exhausted };
}

function bestInTopic(candidates: ItemRef[], cards: Map<string, CardState>, now: Date): ItemRef | null {
  const due = candidates
    .filter((i) => cards.has(i.id) && cards.get(i.id)!.dueAt.getTime() <= now.getTime())
    .sort((a, b) => cards.get(a.id)!.box - cards.get(b.id)!.box || (cards.get(a.id)!.lastShownAt?.getTime() ?? 0) - (cards.get(b.id)!.lastShownAt?.getTime() ?? 0));
  if (due.length) return due[0];
  const unseen = candidates.find((i) => !cards.has(i.id));
  if (unseen) return unseen;
  // Everything was seen and nothing is due: practise ahead with the card due soonest rather than stall the learner.
  const ahead = candidates.filter((i) => cards.has(i.id)).sort((a, b) => cards.get(a.id)!.dueAt.getTime() - cards.get(b.id)!.dueAt.getTime());
  return ahead[0] ?? null;
}

/** Wrong answers in a row on `topic`, counted from the most recent answer on that topic. */
export function wrongStreak(recent: RecentAnswer[], topic: string): number {
  let n = 0;
  for (const answer of recent) {
    if (answer.topic !== topic) continue;
    if (answer.correct) break;
    n += 1;
  }
  return n;
}

// ---- grading ---------------------------------------------------------------------------------------------------------------

/** Lower case, NFC, punctuation to spaces, single spaces. Georgian has no case; Latin answers ignore it. */
export function normalizeAnswer(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = keep;
    }
  }
  return prev[b.length];
}

/** An answer in ORIGINAL indexes (toOriginalAnswer maps the displayed ones). */
export type DrillAnswer = { choice?: number; text?: string; order?: number[]; pairs?: number[] };

const sameList = (a: number[] | undefined, b: number[] | undefined) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * FILL_BLANK accepts any listed answer after normalising, and one typo in a word answer of 6+ letters. An answer with digits
 * must match exactly: "1945" is not "1946".
 */
export function gradeAnswer(type: DrillItemType, key: DrillKey, answer: DrillAnswer): boolean {
  switch (type) {
    case 'MCQ':
    case 'TRUE_FALSE':
      return Number.isInteger(answer.choice) && answer.choice === key.correct;
    case 'FILL_BLANK': {
      const given = normalizeAnswer(answer.text ?? '');
      if (!given) return false;
      return (key.accepted ?? []).some((raw) => {
        const want = normalizeAnswer(raw);
        if (!want) return false;
        if (given === want) return true;
        return !/\d/.test(want) && want.length >= 6 && levenshtein(given, want) <= 1;
      });
    }
    case 'ORDERING':
      return sameList(answer.order, key.order);
    case 'MATCHING':
      return sameList(answer.pairs, key.pairs);
    default:
      return false;
  }
}

// ---- shuffling and display ---------------------------------------------------------------------------------------------------

// FNV-1a 32-bit -> mulberry32: a small seeded generator, so the same card and showing give the same order on a reload.
function seededRandom(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * shownOrder[displayIndex] = original index. TRUE_FALSE keeps its order (true, false); ORDERING never starts in the solved
 * order (that would give the answer away); MATCHING shuffles only the right column.
 */
/** A seeded Fisher-Yates permutation of 0..n-1 (also used to pick and order the final exam's questions, finalExam.ts). */
export function seededPermutation(n: number, seed: string): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  const rand = seededRandom(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function shuffleOrder(type: DrillItemType, content: DrillContent, key: DrillKey, seed: string): number[] {
  const n = type === 'ORDERING' ? content.items?.length ?? 0 : type === 'MATCHING' ? content.right?.length ?? 0 : content.options?.length ?? 0;
  if (type === 'FILL_BLANK') return [];
  if (type === 'TRUE_FALSE' || n < 2) return Array.from({ length: n }, (_, i) => i);
  const order = seededPermutation(n, seed);
  if (type === 'ORDERING' && sameList(order, key.order)) order.push(order.shift()!); // rotate: a solved start gives it away
  return order;
}

/** The content as shown: options / items / right column in the shown order. */
export function presentContent(type: DrillItemType, content: DrillContent, shownOrder: number[]): DrillContent {
  const pick = (list?: string[]) => (list ? shownOrder.map((i) => list[i]) : undefined);
  if (type === 'MCQ') return { prompt: content.prompt, options: pick(content.options) };
  if (type === 'ORDERING') return { prompt: content.prompt, items: pick(content.items) };
  if (type === 'MATCHING') return { prompt: content.prompt, left: content.left, right: pick(content.right) };
  if (type === 'TRUE_FALSE') return { prompt: content.prompt, options: content.options };
  return { prompt: content.prompt };
}

/**
 * Display indexes -> original indexes. Returns null when the answer does not fit the question (wrong length, an index out of
 * range, a repeated index): the caller refuses it instead of grading it.
 */
export function toOriginalAnswer(type: DrillItemType, shownOrder: number[], display: DrillAnswer): DrillAnswer | null {
  const map = (d: number) => (Number.isInteger(d) && d >= 0 && d < shownOrder.length ? shownOrder[d] : -1);
  const isPermutation = (list: number[]) => list.length === shownOrder.length && new Set(list).size === list.length && list.every((v) => v >= 0);
  switch (type) {
    case 'MCQ': {
      const choice = map(display.choice ?? -1);
      return choice >= 0 ? { choice } : null;
    }
    case 'TRUE_FALSE':
      return display.choice === 0 || display.choice === 1 ? { choice: display.choice } : null;
    case 'FILL_BLANK':
      return typeof display.text === 'string' && display.text.trim() ? { text: display.text.slice(0, 200) } : null;
    case 'ORDERING': {
      const order = (display.order ?? []).map(map);
      return isPermutation(order) ? { order } : null;
    }
    case 'MATCHING': {
      const pairs = (display.pairs ?? []).map(map);
      return isPermutation(pairs) ? { pairs } : null;
    }
    default:
      return null;
  }
}

/** The right answer in the learner's display terms, shown after the answer (with the stored explanation). */
export function correctAnswerView(type: DrillItemType, key: DrillKey, shownOrder: number[]): DrillAnswer {
  const toDisplay = (original: number) => shownOrder.indexOf(original);
  if (type === 'MCQ') return { choice: toDisplay(key.correct ?? -1) };
  if (type === 'TRUE_FALSE') return { choice: key.correct };
  if (type === 'FILL_BLANK') return { text: key.accepted?.[0] ?? '' };
  if (type === 'ORDERING') return { order: (key.order ?? []).map(toDisplay) };
  return { pairs: (key.pairs ?? []).map(toDisplay) };
}

/** sha256 of a normalised wrong answer: the key of the "explain it differently" cache. */
export function answerHash(answer: DrillAnswer): string {
  const canonical = JSON.stringify({ c: answer.choice ?? null, t: answer.text ? normalizeAnswer(answer.text) : null, o: answer.order ?? null, p: answer.pairs ?? null });
  return createHash('sha256').update(canonical).digest('hex');
}

// ---- the exam gate ---------------------------------------------------------------------------------------------------------

export interface GateTopic { topic: string; status: MasteryStatus; masteryScore: number }

/**
 * "Repeat your weak topics" gate in front of the final exam: it opens when no topic the learner has answered is WEAK or
 * PRACTICING. Topics of the course never answered are listed in `notStarted` for the page, but do not block: the exam itself
 * (and its own rules, e.g. all lessons done) judges them. `pending` = what is left, weakest first.
 */
export function examGate(rows: GateTopic[], coreTopics: string[] = []): { open: boolean; pending: GateTopic[]; mastered: number; total: number; notStarted: string[] } {
  const pending = rows
    .filter((r) => r.status !== 'MASTERED')
    .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.masteryScore - b.masteryScore || a.topic.localeCompare(b.topic));
  const answered = new Set(rows.map((r) => r.topic));
  const notStarted = [...new Set(coreTopics)].filter((t) => !answered.has(t));
  return { open: pending.length === 0, pending, mastered: rows.length - pending.length, total: rows.length, notStarted };
}
