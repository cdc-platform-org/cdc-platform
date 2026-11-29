/**
 * Personal courses - material from the platform knowledge base (RAG) for a learner's goal.
 * Exports: KnowledgePassage, findPassagesForGoal, clearPassageCache, rankPassages.
 *
 * The knowledge base (cdc_knowledge_documents: admin -> bot knowledge; only PUBLISHED + PUBLIC rows) is keyword-searched, like the check Aia already does
 * in services/aiaKnowledge (same stems, tolerant of Georgian case endings; that module is only imported, never changed):
 * a passage scores by how many key words of the goal it contains, the best few are handed to the model as DATA. Nothing
 * here decides whether a course may be built - a goal with no material is still built from general knowledge, flagged
 * `grounded: false`, and recorded as a "resource to add" for the admins (recordGoalGap).
 * Passages are cached for a minute (one shared load); the text never leaves the server except inside a prompt fence.
 */
import { prisma } from '../../lib/prisma';
import { recordKnowledgeGap } from '../aiaKnowledge';
import { stemOf, topicTerms } from '../aiaKnowledge/topicSearch';

export interface KnowledgePassage {
  source: string;
  text: string;
}

interface Indexed extends KnowledgePassage {
  stems: Set<string>;
}

// Same gate as services/knowledgeBase: only PUBLISHED + PUBLIC text may reach a prompt. A DRAFT, an ARCHIVED or an
// INTERNAL (paid / closed) document must never be quoted to a learner, so it is filtered out in the query itself.
const PUBLIC_PUBLISHED = { status: 'PUBLISHED', visibility: 'PUBLIC' } as const;

const CACHE_TTL_MS = 60_000;
const MAX_PASSAGES = 5;
const PASSAGE_CHARS = 1400;
const WORD = /[\p{L}\p{N}_$]{2,}/gu;

let cache: { loadedAt: number; passages: Indexed[] } | null = null;
let loading: Promise<Indexed[]> | null = null;

export function clearPassageCache(): void {
  cache = null;
  loading = null;
}

const stemsOfText = (text: string): Set<string> => new Set((text.normalize('NFKC').toLowerCase().match(WORD) ?? []).map(stemOf));

function load(): Promise<Indexed[]> {
  if (cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) return Promise.resolve(cache.passages);
  if (loading) return loading;
  const run = (async () => {
    const rows = await prisma.cdcKnowledgeDocument.findMany({ where: PUBLIC_PUBLISHED, select: { sourceFilename: true, content: true } });
    const passages = rows.map((r) => ({ source: r.sourceFilename, text: r.content, stems: stemsOfText(r.content) }));
    cache = { loadedAt: Date.now(), passages };
    return passages;
  })();
  loading = run;
  const done = () => {
    if (loading === run) loading = null;
  };
  run.then(done, done);
  return run;
}

/** Best passages first: those holding the most key words of the goal (at least half of them, at least one). */
export function rankPassages(terms: readonly string[], passages: readonly Indexed[], limit = MAX_PASSAGES): KnowledgePassage[] {
  if (terms.length === 0) return [];
  const need = Math.max(1, Math.ceil(terms.length / 2));
  return passages
    .map((p) => ({ p, hits: terms.filter((t) => p.stems.has(t)).length }))
    .filter((x) => x.hits >= need)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, limit)
    .map((x) => ({ source: x.p.source, text: x.p.text.slice(0, PASSAGE_CHARS) }));
}

/** Passages for the goal; an empty list when the base has nothing (or cannot be read: a lookup failure never blocks a course). */
export async function findPassagesForGoal(goal: string): Promise<KnowledgePassage[]> {
  try {
    return rankPassages(topicTerms(goal), await load());
  } catch (err) {
    console.error('[personalCourses/knowledge] lookup failed:', err instanceof Error ? err.message : err);
    return [];
  }
}

/** Tells the admin list ("resources to add") that a learner asked for a topic the base does not cover. Best effort. */
export async function recordGoalGap(goal: string, language: string, moduleTitles: string[]): Promise<void> {
  try {
    await recordKnowledgeGap({ topic: goal, language, moduleTitles, blocked: false, passages: 0, countRequest: true });
  } catch (err) {
    console.error('[personalCourses/knowledge] could not record the gap:', err instanceof Error ? err.message : err);
  }
}
