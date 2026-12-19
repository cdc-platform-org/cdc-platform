/**
 * Fits the texts of a model answer to the plan's character limits (plan.ts TEXT_LIMITS) before the Zod schemas see them. A model asked for
 * "about 820 characters, never over 900" sometimes writes 950; a hard `max(900)` then failed the block on every retry and threw away the whole
 * drafted lesson (seen on "re-voice the old videos": `too_big` on slides.0.narration). Small overruns are cut at a sentence end; a narration far
 * over the limit is sent back to the model once more (cutting it would drop half an example), and on the final try it is cut as well.
 * Quiz questions and answer options are never cut before the final try (a cut can drop the condition the answer depends on, or make two options
 * identical); options that are identical after fitting are always refused.
 * Bullet LISTS longer than MAX_BULLETS are joined down on every try (fitBulletList): an example slide with one bullet per step failed the block
 * on all three tries (`slides.1.bullets: Too big`) even with the error in the retry hint. A list that cannot be joined without losing bullets
 * goes back to the model before the final try, and on the final try loses its last bullets (the narration speaks every step anyway).
 * Pure code, no AI and no database: the callers are lessonDraft.ts, draft.ts (tool tutorials) and learning/lessonStoryboard.ts.
 */
import { MAX_BULLETS, TEXT_LIMITS } from './plan';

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

/** Slides and quiz texts never show links or e-mail addresses (lessonDraft.ts, draft.ts). */
export const stripLinks = (s: string) => s.replace(/(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+/gi, '').replace(/[ \t]{2,}/g, ' ').trim();

/** fitBullets joins lists up to this many times the cap (64 for 4); a longer list is not a slide, it is a broken answer. */
export const MAX_JOIN_FACTOR = 16;

/** Two bullets as one: "Open the file." + "Save it" -> "Open the file; Save it" (the left one's closing punctuation would read ".;"). */
const joinBullets = (a: string, b: string) => `${a.replace(/[\s.,;:…]+$/, '')}; ${b}`;
/** A model's own step number ("3. ", "4) "). The renderer numbers "steps" itself, so once two steps share a line it would sit beside the wrong marker. */
const OWN_NUMBER = /^\d{1,2}[.)]\s+/;

/** Fewest groups of NEIGHBOURING bullets that each join under charMax; filling every group as far as it goes is optimal for this. */
function packBullets(list: string[], charMax: number): string[] {
  const out: string[] = [];
  for (const b of list) {
    const joined = out.length ? joinBullets(out[out.length - 1], b) : '';
    if (out.length && joined.length <= charMax) out[out.length - 1] = joined;
    else out.push(b);
  }
  return out;
}

/**
 * Brings a model's bullet list to at most `max` items, keeping the text where it can. In order: `clean` (link removal) and a cut to `charMax`
 * at a word for each bullet, empty and repeated (case-insensitive) bullets removed; then, only if still over `max`, step numbers are taken off
 * and the two NEIGHBOURING bullets with the shortest joined text are joined while that fits `charMax` (earliest pair on a tie: deterministic,
 * order kept). If that gets stuck above `max`, the fewest-groups packing is used instead, which can still keep everything. Whatever does not
 * fit even then is returned in `dropped`. Null when the value is not a list of strings, or is a runaway list: the schema rejects those.
 */
export function fitBulletList(value: unknown, max: number = MAX_BULLETS, charMax: number = TEXT_LIMITS.bullet, clean: (s: string) => string = (s) => s): { kept: string[]; dropped: string[] } | null {
  // The join loop is quadratic, so a runaway answer (thousands of items) is not joined at all.
  if (!Array.isArray(value) || value.length > max * MAX_JOIN_FACTOR || !value.every((b) => typeof b === 'string')) return null;
  const seen = new Set<string>();
  const list = (value as string[]).map((b) => fitWords(clean(b), charMax)).filter((b) => {
    const key = b.toLowerCase();
    if (!b || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (list.length <= max) return { kept: list, dropped: [] };
  const unnumbered = list.map((b) => b.replace(OWN_NUMBER, '') || b);
  const joined = [...unnumbered];
  while (joined.length > max) {
    let best = -1;
    for (let i = 0; i < joined.length - 1; i++) {
      const length = joinBullets(joined[i], joined[i + 1]).length;
      if (length <= charMax && (best < 0 || length < joinBullets(joined[best], joined[best + 1]).length)) best = i;
    }
    if (best < 0) break;
    joined.splice(best, 2, joinBullets(joined[best], joined[best + 1]));
  }
  const fitted = joined.length <= max ? joined : packBullets(unnumbered, charMax);
  return { kept: fitted.slice(0, max), dropped: fitted.slice(max) };
}

const warnDropped = (dropped: string[], max: number) =>
  console.warn(`[fitText] dropped ${dropped.length} bullet(s) that did not fit a ${max}-bullet slide: ${JSON.stringify(dropped).slice(0, 200)}`);

/** fitBulletList for a caller with no retry: what does not fit is dropped (and logged, never silently). Not a list of strings: unchanged. */
export function fitBullets(value: unknown, max: number = MAX_BULLETS, charMax: number = TEXT_LIMITS.bullet, clean?: (s: string) => string): unknown {
  const fitted = fitBulletList(value, max, charMax, clean);
  if (!fitted) return value;
  if (fitted.dropped.length) warnDropped(fitted.dropped, max);
  return fitted.kept;
}

/** A whole plan answer {slides[{bullets}]} (tool tutorials, draft.ts): every slide's bullets fitted. Anything else is returned as is. */
export function fitPlanBullets(raw: unknown): unknown {
  if (!isRecord(raw) || !Array.isArray(raw.slides)) return raw;
  return { ...raw, slides: raw.slides.map((s) => (isRecord(s) ? { ...s, bullets: fitBullets(s.bullets, MAX_BULLETS, TEXT_LIMITS.bullet, stripLinks) } : s)) };
}

/**
 * One slide of a lesson block. Joins happen on every try (the model ignored "Too big" retry hints three times in a row); a list that would
 * still LOSE bullets is sent back to the model first, like a narration far over its limit, and dropped only on the final try.
 */
function fitSlideBullets(value: unknown, slide: number, last: boolean): unknown {
  const fitted = fitBulletList(value, MAX_BULLETS, TEXT_LIMITS.bullet, stripLinks);
  if (!fitted) return value;
  if (fitted.dropped.length && !last) throw new Error(`slide ${slide} has more bullets than fit on screen; write at most ${MAX_BULLETS - 1} bullets under 12 words each and say the rest in the narration`);
  if (fitted.dropped.length) warnDropped(fitted.dropped, MAX_BULLETS);
  return fitted.kept;
}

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
        bullets: fitSlideBullets(s.bullets, i + 1, last),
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
