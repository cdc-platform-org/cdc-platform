/**
 * Course generation from knowledge sources - the sources behind ONE built lesson, for the generators that write its full material:
 * slides, audio drill, quiz and assignments (learning/lessonContentGenerator.ts) and both narrated videos
 * (learning/courseVideoGeneratorService.ts, videoTutorials/lessonInteractive.ts).
 * Exports: groundLesson, assertPlanSourcesLive, LessonGrounding, GroundingPassage, SOURCES_GONE_MESSAGE, PASSAGES_LOST_MESSAGE,
 * PLAN_SOURCES_GONE_MESSAGE. How the result is written into prompts: groundingPrompt.ts.
 *
 * A lesson is "grounded" when it carries generatedContent.ragDraft (build.ts); other lessons get null and are generated as before.
 *  - Removed documents are out completely: their passages, and every text derived from them. Key terms keep their citations, so only
 *    the affected ones go; outline and objectives have none per line, so they all go. A replaced version counts as removed for the
 *    derived text, while its verified successor supplies the passages. When nothing published is left, the generation FAILS instead
 *    of writing from the model's own knowledge.
 *  - Cited passages, and the stand-ins for lost ones, always come first and are never dropped (cut to fair shares when they do not
 *    all fit); then their neighbours, then other passages that share words with the lesson.
 *  - A re-index gives every chunk a new id, so a cited passage is also recognised by its stored opening words (`anchor`). Lost ones
 *    are searched in their own document by keywords, then by meaning. A document of which nothing is found FAILS the generation: its
 *    opening is never used as a stand-in, and a word that most of its passages share does not count as found.
 * Embeddings are only asked for in that last case, so the same lesson normally gets the same passages, which keeps the saved video
 * draft reusable (its key hashes the notes, videoTutorials/lessonDraftStore.ts).
 */
import { z } from 'zod';
import { clearKnowledgeIndex, getKnowledgeIndex, rankEntries } from '../knowledgeBase';
import type { IndexEntry } from '../knowledgeBase';
import { embedQuery } from '../knowledgeBase/hybridSearch';
import { passageMatches, topicTerms } from '../knowledgeBase/textTerms';
import { fairShares, isGlossaryDocument, selectGroundingChunks } from './selection';
import type { RankedChunk } from './selection';
import { CitedDocument, SourceStatus, resolveSources } from './sourceStatus';

const LIMITS = { maxChunks: 12, maxChars: 12_000 };
/** How much of the documents' beginnings is offered to the video notes for the room the passages leave. */
const OPENING_LIMITS = { maxChunks: 6, maxChars: 6_000 };

export const SOURCES_GONE_MESSAGE =
  'The knowledge sources of this lesson are no longer published. Publish them again or build the lesson from other sources.';
export const PASSAGES_LOST_MESSAGE =
  'The passages this lesson cites were not found in the current version of its documents. Build the lesson from the knowledge sources again.';
export const PLAN_SOURCES_GONE_MESSAGE =
  'A knowledge source of this video lesson was removed or replaced. Generate the video lesson again first.';

// Stored JSON: only what is needed here is read, and an odd value never breaks the generation of the rest.
const storedDraft = z.object({
  outline: z.array(z.string()).catch([]),
  objectives: z.array(z.string()).catch([]),
  keyTerms: z.array(z.object({ term: z.string(), definition: z.string(), sources: z.array(z.string()).catch([]) })).catch([]),
  sources: z
    .array(z.object({ id: z.string().catch(''), sourceKey: z.string(), title: z.string().catch(''), documentId: z.string().nullable().catch(null), chunkId: z.string().nullable().catch(null), anchor: z.string().catch('') }))
    .catch([]),
});

export interface GroundingPassage {
  /** "S1".."Sn" of THIS generation (not the ids of the syllabus preview). */
  id: string;
  sourceKey: string;
  documentId: string;
  title: string;
  kind: 'document' | 'glossary';
  content: string;
  /** True: the lesson was built from this passage, or it stands in for a cited one that a new version rewrote. */
  cited: boolean;
}

export interface LessonGrounding {
  outline: string[];
  objectives: string[];
  /** `documents`: where the definition comes from (for the player's cards, videoTutorials/lessonCallouts.ts; not part of prompts). */
  keyTerms: { term: string; definition: string; documents?: (CitedDocument & { title: string })[] }[];
  /** Cited passages first, each group in reading order. */
  passages: GroundingPassage[];
  /** Beginnings of the same documents, not among the passages: only fills leftover room in the video notes. */
  opening: string[];
  /** The published documents all of this came from. */
  documents: CitedDocument[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

const PROBE_CHARS = 80;
const MIN_PROBE_CHARS = 20;
/** Text found in more passages than this is boilerplate (a repeated header or ending) and says nothing about the place. */
const MAX_PROBE_HITS = 2;

/**
 * Where one cited passage is now: by its id, else by its stored opening words - all of them, then their start, then their end
 * (when the text was cut at other places, one end usually still sits inside a single passage).
 */
function locateCited(live: readonly IndexEntry[], texts: readonly string[], source: { chunkId: string | null; anchor: string }): number[] {
  const byId = source.chunkId ? live.findIndex((e) => e.chunkId === source.chunkId) : -1;
  if (byId >= 0) return [byId];
  const anchor = flat(source.anchor);
  if (anchor.length < MIN_PROBE_CHARS) return [];
  for (const probe of new Set([anchor, anchor.slice(0, PROBE_CHARS), anchor.slice(-PROBE_CHARS)])) {
    const hits = texts.flatMap((t, i) => (t.includes(probe) ? [i] : []));
    if (hits.length > 0 && hits.length <= MAX_PROBE_HITS) return hits;
  }
  return [];
}

export async function groundLesson(lesson: { title: string; generatedContent?: unknown }): Promise<LessonGrounding | null> {
  const raw = isRecord(lesson.generatedContent) ? lesson.generatedContent.ragDraft : undefined;
  if (!isRecord(raw)) return null;
  const draft = storedDraft.parse(raw);

  const { statuses, liveRows } = await resolveSources(draft.sources);
  // By row id: the cached index may be older than the database, and its file names older than a rename.
  const readLive = async () => (await getKnowledgeIndex()).entries.filter((e) => liveRows.has(e.documentId));
  let live = await readLive();
  const missing = () => [...liveRows.values()].some((name) => !live.some((e) => liveRows.get(e.documentId) === name));
  if (missing()) {
    // Published on another server instance a moment ago: the cache here does not know it yet.
    clearKnowledgeIndex();
    live = await readLive();
  }
  if (live.length === 0) throw new Error(SOURCES_GONE_MESSAGE);

  // Text the syllabus model derived from a version that is no longer published must not come back through the lesson plan.
  const intact = new Set(statuses.filter((s) => s.state === 'live' || s.state === 'pending_replacement').map((s) => `${s.documentId ?? ''}|${s.sourceKey}`));
  const validRefs = new Set(draft.sources.filter((s) => intact.has(`${s.documentId ?? ''}|${s.sourceKey}`)).map((s) => s.id));
  const allIntact = validRefs.size === new Set(draft.sources.map((s) => s.id)).size;
  const outline = allIntact ? draft.outline : [];
  const objectives = allIntact ? draft.objectives : [];
  const keyTerms = draft.keyTerms.filter((t) => t.sources.length > 0 && t.sources.every((s) => validRefs.has(s)));

  const { passages, opening } = await selectPassages(live, liveRows, draft.sources, statuses, [lesson.title, ...outline, ...keyTerms.map((t) => t.term)].join('\n'));
  return {
    outline,
    objectives,
    keyTerms: keyTerms.map(({ term, definition, sources }) => ({
      term,
      definition,
      documents: draft.sources.filter((s) => sources.includes(s.id)).map((s) => ({ sourceKey: s.sourceKey, documentId: s.documentId, title: s.title || s.sourceKey })),
    })),
    passages: passages.map(({ entry, content, cited }, i) => ({
      id: `S${i + 1}`,
      sourceKey: entry.sourceFilename,
      documentId: entry.documentId,
      title: entry.title,
      kind: isGlossaryDocument(entry) ? 'glossary' : 'document',
      content,
      cited,
    })),
    opening: opening.map((e) => e.content),
    documents: [...new Map(live.map((e) => [e.documentId, { sourceKey: e.sourceFilename, documentId: e.documentId }])).values()],
  };
}

type StoredSource = z.infer<typeof storedDraft>['sources'][number];
type Ranked = RankedChunk<IndexEntry>;

/** Best passages by words that tell passages apart: a word most of them share would rank them all alike, that is, from the start. */
function byKeywords(chunks: readonly Ranked[], terms: readonly string[]): Ranked[] {
  const rare = terms.filter((t) => {
    const holding = chunks.filter((c) => c.entry.stems.has(t)).length;
    return holding > 0 && holding <= Math.max(2, chunks.length / 4);
  });
  // The passage's own text must hold the word: a match on the document title is the same for every passage.
  return rank(chunks, rare, null).filter((c) => rare.some((t) => c.entry.stems.has(t)));
}

function rank(chunks: readonly Ranked[], terms: readonly string[], vector: ArrayLike<number> | null): Ranked[] {
  const byEntry = new Map(chunks.map((c) => [c.entry, c]));
  return rankEntries(chunks.map((c) => c.entry), { terms, vector }, { topK: chunks.length, minScore: 0 })
    .filter((h) => !vector || h.relevant)
    .map((h) => ({ ...byEntry.get(h.entry)!, score: h.score }));
}

/** Passages used in place of one lost citation. */
const STAND_INS = 3;

async function selectPassages(live: IndexEntry[], liveRows: ReadonlyMap<string, string>, sources: StoredSource[], statuses: SourceStatus[], query: string) {
  const chunks = live.map((entry, position): Ranked => ({ entry, score: 0, position }));
  const texts = live.map((e) => flat(e.content));
  const terms = topicTerms(query);
  const topics = query.split('\n').map((line) => topicTerms(line));
  let vector: Promise<number[] | null> | undefined;

  const located = new Set<number>();
  for (const name of new Set(liveRows.values())) {
    const own = chunks.filter((c) => liveRows.get(c.entry.documentId) === name);
    const cites = sources.filter((s) => statuses.some((t) => t.servedBy === name && t.sourceKey === s.sourceKey && t.documentId === s.documentId));
    const places = cites.map((s) => locateCited(live, texts, s));
    places.flat().forEach((i) => located.add(i));
    if (places.every((p) => p.length > 0)) continue;

    // Rewritten passages usually keep most of their words, so the stored opening words are searched for first.
    const rewritten = cites.filter((_, i) => places[i].length === 0).flatMap((s) => {
      const words = topicTerms(s.anchor);
      const best = words.length > 0 ? byKeywords(own, words)[0] : undefined;
      return best && passageMatches(words, best.entry.stems) ? [best] : [];
    });
    let found = rewritten;
    if (found.length === 0) {
      // A document that fits whole needs no search.
      const whole = selectGroundingChunks(own, LIMITS);
      if (!whole.truncated) found = whole.chosen;
    }
    // One chance word is not a match: the passage must be about the title, one outline point or one term.
    if (found.length === 0) found = byKeywords(own, terms).filter((c) => topics.some((t) => passageMatches(t, c.entry.stems))).slice(0, STAND_INS);
    if (found.length === 0) {
      // By meaning: a Georgian lesson over an English document shares no words with it.
      const queryVector = await (vector ??= embedQuery(query));
      if (queryVector) found = rank(own, [], queryVector).slice(0, STAND_INS);
    }
    if (found.length === 0 && places.every((p) => p.length === 0)) throw new Error(PASSAGES_LOST_MESSAGE);
    found.forEach((c) => located.add(c.position));
  }

  const cited = [...located].sort((a, b) => a - b);
  const contents = fairShares(cited.map((i) => live[i].content), LIMITS.maxChars);
  const wasCut = cited.some((i, n) => contents[n].length < live[i].content.length);

  // Tier by tier within one budget: a later tier never pushes out a passage of an earlier one, whichever document it is from.
  const taken = new Set(cited);
  let room = wasCut ? 0 : LIMITS.maxChars - contents.reduce((n, t) => n + t.length, 0);
  const pack = (tier: readonly Ranked[], limits: { maxChunks: number; maxChars: number }) => {
    const { chosen } = selectGroundingChunks([...new Map(tier.filter((c) => !taken.has(c.position)).map((c) => [c.position, c])).values()], limits);
    chosen.forEach((c) => taken.add(c.position));
    return chosen;
  };
  const neighbours = chunks.filter((c) => cited.some((i) => Math.abs(i - c.position) === 1 && live[i].sourceFilename === c.entry.sourceFilename));
  const others = [neighbours, byKeywords(chunks, terms)].flatMap((tier) => {
    const chosen = pack(tier, { maxChunks: Math.max(0, LIMITS.maxChunks - taken.size), maxChars: room });
    room -= chosen.reduce((n, c) => n + c.entry.content.length, 0);
    return chosen;
  });
  return {
    passages: [
      ...cited.map((i, n) => ({ entry: live[i], content: contents[n], cited: true })),
      ...others.map((c) => ({ entry: c.entry, content: c.entry.content, cited: false })),
    ],
    opening: pack(chunks, OPENING_LIMITS).map((c) => c.entry),
  };
}

/** A stored video plan is spoken again only while the very versions it was written from are published (a waiting newer one is fine). */
export async function assertPlanSourcesLive(documents: readonly CitedDocument[] | undefined): Promise<void> {
  if (!documents?.length) return;
  const { statuses } = await resolveSources(documents);
  if (statuses.some((s) => s.state === 'removed' || s.state === 'replaced')) throw new Error(PLAN_SOURCES_GONE_MESSAGE);
}
