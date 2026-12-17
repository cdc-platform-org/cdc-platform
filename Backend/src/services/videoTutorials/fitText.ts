/**
 * Fits the texts of a model answer to the plan's character limits (plan.ts TEXT_LIMITS) before the Zod schemas see them. A model asked for
 * "about 820 characters, never over 900" sometimes writes 950; a hard `max(900)` then failed the block on every retry and threw away the whole
 * drafted lesson (seen on "re-voice the old videos": `too_big` on slides.0.narration). Small overruns are cut at a sentence end; a narration far
 * over the limit is sent back to the model once more (cutting it would drop half an example), and on the final try it is cut as well.
 * Quiz questions and answer options are never cut before the final try (a cut can drop the condition the answer depends on, or make two options
 * identical); options that are identical after fitting are always refused.
 * Pure code, no AI and no database: the drafter that calls it is lessonDraft.ts.
 */
import { TEXT_LIMITS } from './plan';

/** A narration up to this share over its limit is cut without asking the model again. */
export const NARRATION_OVERFLOW_SHARE = 1.2;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Cuts at the last sentence end that fits (keeping at least half the limit), else at the last space, else hard. */
export function fitToSentence(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  // One character past the window, so a period inside a token ("v2.5", "Node.js") that happens to sit on the boundary is not a sentence end.
  const probe = text.slice(0, max + 1);
  let end = -1;
  for (const m of probe.matchAll(/[.!?…।]+["')\]»”]*(?=\s)/g)) if (m.index! + m[0].length <= max) end = m.index! + m[0].length;
  if (end >= max / 2) return text.slice(0, end).trim();
  return fitWords(text, max);
}

/** Cuts at the last space that fits and drops a dangling comma/colon; for titles, bullets and answer options. */
export function fitWords(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const window = text.slice(0, max);
  const space = window.lastIndexOf(' ');
  return (space > max / 2 ? window.slice(0, space) : window).replace(/[\s,;:–—-]+$/, '').trim();
}

const fit = (v: unknown, max: number, how: (s: string, max: number) => string) => (typeof v === 'string' ? how(v, max) : v);

/** A text too far over its limit to cut safely: the error asks the model to shorten it (only before the final try). */
function checkLength(value: unknown, max: number, share: number, label: string, last: boolean): void {
  if (last || typeof value !== 'string') return;
  const length = value.replace(/\s+/g, ' ').trim().length;
  if (length > max * share) throw new Error(`${label} has ${length} characters; keep it under ${max}. Shorten it, do not split it into more slides`);
}
const checkNarration = (value: unknown, label: string, last: boolean) => checkLength(value, TEXT_LIMITS.narration, NARRATION_OVERFLOW_SHARE, label, last);

/** The outline answer: {intro, blocks[{title, keyPoint, focus}]}. Anything not shaped like that is returned as is for Zod to reject. */
export function fitOutlineAnswer(raw: unknown, last: boolean): unknown {
  if (!isRecord(raw)) return raw;
  checkNarration(raw.intro, 'the intro', last);
  const blocks = Array.isArray(raw.blocks)
    ? raw.blocks.map((b) => (isRecord(b) ? { ...b, title: fit(b.title, TEXT_LIMITS.title, fitWords), keyPoint: fit(b.keyPoint, 220, fitToSentence), focus: fit(b.focus, 220, fitToSentence) } : b))
    : raw.blocks;
  return { ...raw, intro: fit(raw.intro, TEXT_LIMITS.narration, fitToSentence), blocks };
}

/** One block answer: {slides[{title, bullets, narration, ...}], checkpoint{question, options, praiseText, explanationText, ...}}. */
export function fitBlockAnswer(raw: unknown, last: boolean): unknown {
  if (!isRecord(raw)) return raw;
  const slides = Array.isArray(raw.slides)
    ? raw.slides.map((s, i) => {
      if (!isRecord(s)) return s;
      checkNarration(s.narration, `the narration of slide ${i + 1}`, last);
      return {
        ...s,
        title: fit(s.title, TEXT_LIMITS.title, fitWords),
        bullets: Array.isArray(s.bullets) ? s.bullets.map((b) => fit(b, TEXT_LIMITS.bullet, fitWords)) : s.bullets,
        narration: fit(s.narration, TEXT_LIMITS.narration, fitToSentence),
      };
    })
    : raw.slides;
  const c = raw.checkpoint;
  if (isRecord(c)) {
    checkLength(c.question, TEXT_LIMITS.question, 1, 'the question', last);
    if (Array.isArray(c.options)) c.options.forEach((o, i) => checkLength(o, TEXT_LIMITS.option, 1, `answer option ${i + 1}`, last));
  }
  const checkpoint = isRecord(c)
    ? {
      ...c,
      question: fit(c.question, TEXT_LIMITS.question, fitWords),
      options: Array.isArray(c.options) ? c.options.map((o) => fit(o, TEXT_LIMITS.option, fitWords)) : c.options,
      praiseText: fit(c.praiseText, TEXT_LIMITS.praise, fitToSentence),
      explanationText: fit(c.explanationText, TEXT_LIMITS.explanation, fitToSentence),
    }
    : c;
  if (isRecord(checkpoint) && Array.isArray(checkpoint.options)) {
    const texts = checkpoint.options.map((o) => (typeof o === 'string' ? o.toLowerCase() : o));
    if (new Set(texts).size < texts.length) throw new Error('two answer options are the same; write 3 different, short options');
  }
  return { ...raw, slides, checkpoint };
}
