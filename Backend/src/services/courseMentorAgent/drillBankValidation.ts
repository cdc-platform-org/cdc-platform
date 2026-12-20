/**
 * Mastery Drill — deterministic checks on the questions the model wrote for a lesson bank, before any of them is stored.
 * A question a program cannot grade fairly is dropped, never "fixed" by another model call: exactly one correct option,
 * no duplicate options, a fill-in gap whose answer is not in the sentence, a topic that is one of the lesson's topics,
 * a quote that really is in the teacher's material. Pure: no database, no model. I/O lives in drillBank.ts.
 * Exports: rawBankSchema, RawBankItem, ValidBankItem, validateBankItems, TRUE_FALSE_LABELS, trueFalseLabels.
 */
import { createHash } from 'crypto';
import { z } from 'zod';
import { normalizeAnswer, shuffleOrder, type DrillContent, type DrillItemType, type DrillKey } from './drillEngine';
import { snapTopic } from './topicMastery';

// Loose on purpose: the model leaves out fields or sends null for the ones a type does not use. The real checks are below.
const rawItem = z.object({
  topic: z.string().optional().nullable(),
  type: z.string(),
  difficulty: z.string().optional().nullable(),
  prompt: z.string(),
  options: z.array(z.string()).optional().nullable(),
  correct: z.number().optional().nullable(),
  answer: z.boolean().optional().nullable(),
  accepted: z.array(z.string()).optional().nullable(),
  items: z.array(z.string()).optional().nullable(),
  left: z.array(z.string()).optional().nullable(),
  right: z.array(z.string()).optional().nullable(),
  explanation: z.string().optional().nullable(),
  quote: z.string().optional().nullable(),
});
export const rawBankSchema = z.object({ items: z.array(rawItem).max(200) });
export type RawBankItem = z.infer<typeof rawItem>;

export interface ValidBankItem {
  topic: string;
  type: DrillItemType;
  difficulty: 'easy' | 'medium' | 'hard';
  content: DrillContent;
  answerKey: DrillKey;
  explanation: string;
  sourceExcerpt: string | null;
  examOnly: boolean;
  contentHash: string;
}

/** The two options of a TRUE_FALSE question, written by code (never by the model), in the order true, false. */
export const TRUE_FALSE_LABELS: Record<string, [string, string]> = {
  ka: ['მართალია', 'მცდარია'],
  en: ['True', 'False'],
  de: ['Richtig', 'Falsch'],
  fr: ['Vrai', 'Faux'],
  es: ['Verdadero', 'Falso'],
  tr: ['Doğru', 'Yanlış'],
  az: ['Doğru', 'Yanlış'],
  hy: ['Ճիշտ է', 'Սխալ է'],
  uk: ['Правда', 'Неправда'],
};
export const trueFalseLabels = (locale: string): [string, string] => TRUE_FALSE_LABELS[locale] ?? TRUE_FALSE_LABELS.en;

const text = (value: string | null | undefined, max: number) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (values: string[] | null | undefined, max: number) => (values ?? []).map((v) => text(v, max)).filter(Boolean);
const distinct = (values: string[]) => new Set(values.map(normalizeAnswer)).size === values.length && values.every((v) => normalizeAnswer(v));
const DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const BLANK = /_{3,}/;

// A seeded, never-solved permutation: ORDERING items / MATCHING right entries are stored scrambled, so the stored content is
// not itself the answer (the key says where each one belongs).
function scramble(values: string[], seed: string): { stored: string[]; positionOf: number[] } {
  const identity = values.map((_, i) => i);
  const perm = shuffleOrder('ORDERING', { prompt: '', items: values }, { order: identity }, seed);
  const stored = perm.map((i) => values[i]);
  const positionOf = identity.map((original) => perm.indexOf(original)); // original index -> stored index
  return { stored, positionOf };
}

function hashOf(type: string, prompt: string, parts: string[]): string {
  return createHash('sha256').update(JSON.stringify([type, normalizeAnswer(prompt), parts.map(normalizeAnswer).sort()])).digest('hex');
}

type Shaped = { content: DrillContent; answerKey: DrillKey; parts: string[] } | null;

function shape(type: DrillItemType, raw: RawBankItem, prompt: string, locale: string): Shaped {
  switch (type) {
    case 'MCQ': {
      const options = list(raw.options, 200);
      const correct = raw.correct;
      if (options.length < 3 || options.length > 5 || !distinct(options)) return null;
      if (!Number.isInteger(correct) || (correct as number) < 0 || (correct as number) >= options.length) return null;
      if (options.some((o) => /^(all|none) of the above$/i.test(o))) return null;
      return { content: { prompt, options }, answerKey: { correct: correct as number }, parts: options };
    }
    case 'TRUE_FALSE': {
      if (typeof raw.answer !== 'boolean') return null;
      return { content: { prompt, options: trueFalseLabels(locale) }, answerKey: { correct: raw.answer ? 0 : 1 }, parts: [] };
    }
    case 'FILL_BLANK': {
      const accepted = list(raw.accepted, 60).slice(0, 4);
      const blanks = prompt.match(/_{3,}/g) ?? [];
      if (blanks.length !== 1 || !accepted.length || !distinct(accepted)) return null;
      if (accepted.some((a) => a.split(' ').length > 4)) return null;
      const sentence = ` ${normalizeAnswer(prompt)} `;
      if (accepted.some((a) => sentence.includes(` ${normalizeAnswer(a)} `))) return null; // the answer is given away
      return { content: { prompt }, answerKey: { accepted }, parts: [] };
    }
    case 'ORDERING': {
      const items = list(raw.items, 160);
      if (items.length < 3 || items.length > 6 || !distinct(items)) return null;
      const { stored, positionOf } = scramble(items, `${prompt}|order`);
      return { content: { prompt, items: stored }, answerKey: { order: positionOf }, parts: items };
    }
    case 'MATCHING': {
      const left = list(raw.left, 120);
      const right = list(raw.right, 160);
      if (left.length < 3 || left.length > 6 || left.length !== right.length || !distinct(left) || !distinct(right)) return null;
      const { stored, positionOf } = scramble(right, `${prompt}|match`);
      return { content: { prompt, left, right: stored }, answerKey: { pairs: positionOf }, parts: [...left, ...right] };
    }
    default:
      return null;
  }
}

/**
 * Keeps the questions a program can grade and drops the rest (with a count per reason, for the log). Topics are snapped to
 * the lesson's topics (topicMastery.snapTopic); a question on a topic the lesson does not have is dropped, since no mastery
 * row could ever ask for it. Per topic, questions beyond `drillPerTopic` are kept back for the final exam (examOnly).
 */
export function validateBankItems(
  rawItems: RawBankItem[],
  opts: { lessonTopics: string[]; locale: string; sources: string[]; drillPerTopic: number; maxPerTopic: number }
): { items: ValidBankItem[]; dropped: Record<string, number> } {
  const dropped: Record<string, number> = {};
  const drop = (reason: string) => { dropped[reason] = (dropped[reason] ?? 0) + 1; };
  const topics = new Set(opts.lessonTopics.map((t) => snapTopic(t, opts.lessonTopics, t)));
  const material = ` ${opts.sources.map(normalizeAnswer).join(' ')} `;
  const seen = new Set<string>();
  const perTopic = new Map<string, number>();
  const items: ValidBankItem[] = [];

  for (const raw of rawItems) {
    const type = raw.type.trim().toUpperCase() as DrillItemType;
    const topic = snapTopic(raw.topic, opts.lessonTopics, '');
    if (!topics.has(topic)) { drop('topic'); continue; }
    const prompt = text(raw.prompt, 500);
    if (prompt.length < 8) { drop('prompt'); continue; }
    if (type !== 'FILL_BLANK' && BLANK.test(prompt)) { drop('blank'); continue; }
    const explanation = text(raw.explanation, 800);
    if (explanation.length < 15) { drop('explanation'); continue; }
    const shaped = shape(type, raw, prompt, opts.locale);
    if (!shaped) { drop(`shape:${type}`); continue; }
    const contentHash = hashOf(type, prompt, shaped.parts);
    if (seen.has(contentHash)) { drop('duplicate'); continue; }
    const count = perTopic.get(topic) ?? 0;
    if (count >= opts.maxPerTopic) { drop('over_cap'); continue; }
    seen.add(contentHash);
    perTopic.set(topic, count + 1);
    // A quote is kept only if it really is in the teacher's material (the model is asked to copy one word for word).
    const quote = text(raw.quote, 400);
    const sourceExcerpt = quote && normalizeAnswer(quote).length >= 12 && material.includes(` ${normalizeAnswer(quote)} `) ? quote : null;
    items.push({
      topic,
      type,
      difficulty: DIFFICULTIES.has(raw.difficulty ?? '') ? (raw.difficulty as ValidBankItem['difficulty']) : 'medium',
      content: shaped.content,
      answerKey: shaped.answerKey,
      explanation,
      sourceExcerpt,
      examOnly: count >= opts.drillPerTopic,
      contentHash,
    });
  }
  return { items, dropped };
}
