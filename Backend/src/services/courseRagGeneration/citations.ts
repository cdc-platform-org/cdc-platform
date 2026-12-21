/**
 * Course generation from knowledge sources - grounding the model's syllabus in the supplied chunks (pure, no I/O).
 * Exports: normalizeRef, enforceCitations, flattenGlossary, extractiveSyllabus.
 *
 * The model is told to cite "S1".."Sn" for every lesson, key term and quick check; this file is what makes that a rule
 * rather than a wish: a citation that names no supplied chunk is removed, and an item left without any valid citation is
 * removed too (counted, and shown to the admin as DROPPED_UNCITED) - nothing outside the picked sources is kept silently.
 * extractiveSyllabus is the deterministic fallback when the model is unavailable: an outline cut from the sources themselves.
 */
import type { AiSyllabus } from '../../schemas/courseRagGenerationSchemas';
import type { DraftLesson, DraftSection, GroundingSource } from './types';
import { MAX_TOTAL_LESSONS } from './types';

/** "s3", "[S3]", " S3 " -> "S3"; anything else stays as written (and is then not in the allowed set). */
export function normalizeRef(ref: string): string {
  const m = ref.trim().match(/^\[?\s*s\s*(\d{1,4})\s*\]?$/i);
  return m ? `S${Number(m[1])}` : ref.trim();
}

const validRefs = (refs: readonly string[], allowed: ReadonlySet<string>): string[] =>
  [...new Set(refs.map(normalizeRef).filter((r) => allowed.has(r)))];

export function enforceCitations(
  syllabus: AiSyllabus,
  allowed: ReadonlySet<string>,
  maxLessons: number = MAX_TOTAL_LESSONS
): { sections: DraftSection[]; dropped: number } {
  let dropped = 0;
  let lessonBudget = maxLessons;
  const sections: DraftSection[] = [];
  for (const section of syllabus.sections) {
    const lessons: DraftLesson[] = [];
    for (const lesson of section.lessons) {
      const sources = validRefs(lesson.sources, allowed);
      if (sources.length === 0) {
        // The lesson's own outline is not backed by a supplied chunk: the whole lesson goes, with its terms and checks.
        dropped += 1 + lesson.keyTerms.length + lesson.quickChecks.length;
        continue;
      }
      if (lessonBudget <= 0) continue;
      const keyTerms = lesson.keyTerms.flatMap((t) => {
        const refs = validRefs(t.sources, allowed);
        if (refs.length === 0) dropped++;
        return refs.length ? [{ term: t.term, definition: t.definition, sources: refs }] : [];
      });
      const quickChecks = lesson.quickChecks.flatMap((q) => {
        const refs = validRefs(q.sources, allowed);
        if (refs.length === 0) dropped++;
        return refs.length ? [{ question: q.question, sources: refs }] : [];
      });
      lessons.push({ title: lesson.title, outline: lesson.outline, objectives: lesson.objectives, keyTerms, quickChecks, sources });
      lessonBudget--;
    }
    if (lessons.length === 0) continue;
    sections.push({ title: section.title, summary: section.summary, lessons, sources: [...new Set(lessons.flatMap((l) => l.sources))] });
  }
  return { sections, dropped };
}

/** The course glossary: every lesson's key terms, one entry per term (case-insensitive), citations merged. */
export function flattenGlossary(sections: readonly DraftSection[]): { term: string; definition: string; sources: string[] }[] {
  const byTerm = new Map<string, { term: string; definition: string; sources: string[] }>();
  for (const term of sections.flatMap((s) => s.lessons.flatMap((l) => l.keyTerms))) {
    const key = term.term.trim().toLocaleLowerCase();
    const seen = byTerm.get(key);
    if (seen) seen.sources = [...new Set([...seen.sources, ...term.sources])];
    else byTerm.set(key, { term: term.term, definition: term.definition, sources: [...term.sources] });
  }
  return [...byTerm.values()];
}

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);
const HEADING = /^\s{0,3}#{1,4}\s+(.+?)\s*#*\s*$/m;

function chunkLines(content: string): string[] {
  return content
    .split(/\n+|(?<=[.!?։])\s+/)
    .map((line) => line.replace(/^\s*(?:#{1,6}|[-*•]|\d+[.)])\s*/, '').trim())
    .filter((line) => line.length >= 12);
}

/**
 * The fallback outline: one section per document (in prompt order), one lesson per chunk - titled by the chunk's first
 * heading, else its first line - with up to four outline points taken word for word from the chunk. No glossary and no
 * quick checks: inventing those is exactly what a model would be needed for. Every lesson cites its own chunk.
 */
export function extractiveSyllabus(chunks: readonly { source: GroundingSource; content: string }[], lessonCount: number): DraftSection[] {
  const byDoc = new Map<string, { title: string; chunks: { source: GroundingSource; content: string }[] }>();
  for (const c of chunks) {
    const doc = byDoc.get(c.source.sourceKey) ?? { title: c.source.title, chunks: [] };
    doc.chunks.push(c);
    byDoc.set(c.source.sourceKey, doc);
  }
  // Round-robin, so every document gets a lesson before any document gets its second one.
  const docs = [...byDoc.values()];
  const picked = new Map<string, { source: GroundingSource; content: string }[]>();
  let total = 0;
  for (let round = 0; total < lessonCount && docs.some((d) => d.chunks.length > round); round++) {
    for (const doc of docs) {
      const c = doc.chunks[round];
      if (!c || total >= lessonCount) continue;
      picked.set(c.source.sourceKey, [...(picked.get(c.source.sourceKey) ?? []), c]);
      total++;
    }
  }
  return docs.flatMap((doc) => {
    const list = picked.get(doc.chunks[0].source.sourceKey) ?? [];
    const lessons: DraftLesson[] = list.flatMap(({ source, content }) => {
      const lines = chunkLines(content);
      const title = clip(content.match(HEADING)?.[1] ?? lines[0] ?? '', 120);
      if (!title) return [];
      const outline = lines.filter((l) => clip(l, 120) !== title).slice(0, 4).map((l) => clip(l, 400));
      return [{ title, outline: outline.length ? outline : [title], objectives: [], keyTerms: [], quickChecks: [], sources: [source.id] }];
    });
    return lessons.length ? [{ title: clip(doc.title, 200), summary: '', lessons, sources: [...new Set(lessons.flatMap((l) => l.sources))] }] : [];
  });
}
