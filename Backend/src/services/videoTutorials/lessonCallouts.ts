/**
 * The small cards the lesson player shows beside the video for a few seconds: a key term with its definition, the takeaway of a
 * "remember" slide, or the verified source a slide is based on (with an excerpt). Chosen here by code, no model call:
 *  - key term   from the lesson's knowledge draft, at the caption line that first says it;
 *  - source     a cited passage, at a slide whose key words it really holds (textTerms.passageMatches); no match, no card;
 *  - takeaway   the first point of a "remember" slide.
 * At most one card per slide (in that order of preference) and MAX_CALLOUTS per lesson. A position is slide + caption line, so the
 * same cards fit every voice of a plan; timeCallouts() turns it into seconds with the caption times measured by render.ts.
 * Stored with the video (lessonInteractive.ts) and served by lessonOverlays.ts, which drops cards whose document was withdrawn.
 */
import type { LessonGrounding } from '../courseRagGeneration/lessonGrounding';
import type { CitedDocument } from '../courseRagGeneration/sourceStatus';
import { passageMatches, stemSet, topicTerms } from '../knowledgeBase/textTerms';
import type { TutorialPlan } from './plan';
import { splitCaptions } from './script';

export const MAX_CALLOUTS = 12;
/** How long a card stays up unless the next one comes first or the learner opened it (seconds). */
export const CALLOUT_SECONDS = 8;
/** A source card needs at least this many key words of its slide to compare; fewer would match by chance. */
const MIN_SOURCE_TERMS = 4;
const TEXT_MAX = 280;

export type CalloutKind = 'term' | 'takeaway' | 'source';
export interface CaptionCue { start: number; end: number; text: string }
export interface PlannedCallout {
  /** 0-based slide and caption line within it. */
  slide: number;
  caption: number;
  kind: CalloutKind;
  title: string;
  text: string;
  /** Document title shown on the card, and the documents its text comes from (server only: the withdrawal check). */
  source?: string;
  documents?: CitedDocument[];
}
export interface TimedCallout extends PlannedCallout { start: number; end: number }

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
function clip(s: string, max = TEXT_MAX): string {
  const text = flat(s);
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max / 2 ? space : max - 1)}…`;
}

/** The part of a passage closest to the slide: its best sentence and what follows it, cut to a card's length. */
function excerpt(passage: string, terms: readonly string[]): string {
  const sentences = flat(passage).match(/[^.!?։…]+(?:[.!?։…]+|$)/g) ?? [passage];
  const scores = sentences.map((s) => { const stems = stemSet(s); return terms.filter((t) => stems.has(t)).length; });
  return clip(sentences.slice(scores.indexOf(Math.max(...scores))).join(' '));
}

export function planCallouts(plan: TutorialPlan, grounding: Pick<LessonGrounding, 'keyTerms' | 'passages'> | null): PlannedCallout[] {
  const slides = plan.slides.map((slide) => ({ slide, lines: splitCaptions(slide.narration).map(stemSet) }));
  const bySlide = new Map<number, PlannedCallout>();

  for (const term of grounding?.keyTerms ?? []) {
    const words = topicTerms(term.term);
    if (words.length === 0) continue;
    for (const [i, { slide, lines }] of slides.entries()) {
      if (bySlide.has(i) || slide.kind === 'title') continue;
      const caption = lines.findIndex((stems) => words.every((w) => stems.has(w)));
      if (caption < 0) continue;
      const source = term.documents?.[0]?.title;
      bySlide.set(i, {
        slide: i, caption, kind: 'term', title: clip(term.term, 80), text: clip(term.definition),
        ...(source ? { source: clip(source, 120) } : {}),
        ...(term.documents ? { documents: term.documents.map(({ sourceKey, documentId }) => ({ sourceKey, documentId })) } : {}),
      });
      break;
    }
  }

  const cited = (grounding?.passages ?? []).filter((p) => p.cited).map((p) => ({ passage: p, stems: stemSet(p.content) }));
  const used = new Set<string>();
  for (const [i, { slide }] of slides.entries()) {
    if (bySlide.has(i) || slide.kind === 'title' || slide.role === 'remember') continue;
    const terms = topicTerms([slide.title, ...slide.bullets].join(' '));
    if (terms.length < MIN_SOURCE_TERMS) continue;
    const best = cited
      .filter((c) => !used.has(c.passage.id) && passageMatches(terms, c.stems))
      .map((c) => ({ ...c, hits: terms.filter((t) => c.stems.has(t)).length }))
      .sort((a, b) => b.hits - a.hits)[0];
    if (!best) continue;
    const { passage } = best;
    used.add(passage.id);
    bySlide.set(i, {
      slide: i, caption: 0, kind: 'source', title: clip(passage.title, 120), text: excerpt(passage.content, terms),
      source: clip(passage.title, 120), documents: [{ sourceKey: passage.sourceKey, documentId: passage.documentId }],
    });
  }

  for (const [i, { slide }] of slides.entries()) {
    if (bySlide.has(i) || slide.role !== 'remember') continue;
    bySlide.set(i, { slide: i, caption: 0, kind: 'takeaway', title: clip(slide.title, 120), text: clip(slide.bullets[0] ?? '') });
  }
  return [...bySlide.values()].sort((a, b) => a.slide - b.slide).slice(0, MAX_CALLOUTS);
}

/** `cues`: every caption of the plan in order, as rendered. A position outside them (a plan edited since) is left out. */
export function timeCallouts(callouts: readonly PlannedCallout[], plan: TutorialPlan, cues: readonly CaptionCue[]): TimedCallout[] {
  const first: number[] = [];
  let count = 0;
  for (const slide of plan.slides) { first.push(count); count += splitCaptions(slide.narration).length; }
  const placed = callouts.flatMap((c) => {
    const cue = cues[(first[c.slide] ?? Infinity) + c.caption];
    return cue ? [{ ...c, start: cue.start }] : [];
  });
  return placed.map((c, i) => ({ ...c, end: Math.min(c.start + CALLOUT_SECONDS, placed[i + 1]?.start ?? Infinity) }));
}
