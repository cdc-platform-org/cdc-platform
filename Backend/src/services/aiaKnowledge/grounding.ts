/**
 * Aia knowledge - real excerpts for Aia's answers ("grounded" generation).
 * Exports: GROUNDING_TOP_K, EXCERPT_MAX_CHARS, GroundingExcerpt, Grounding, retrieveGrounding.
 *
 * Before Aia builds a course or answers about a module, the server looks the learner's goal up in the knowledge base
 * (knowledgeBase/hybridSearch.ts: keywords + vectors, so a request in any of the nine languages can find Georgian or
 * English material) and hands the best GROUNDING_TOP_K excerpts to the model as data, together with the tools that
 * have a VERIFIED official install page. Only PUBLISHED + PUBLIC chunks can be found (the index never holds anything
 * else). The model never writes a link: a module's `toolKey` is turned into the verified officialInstallUrl by the
 * server (aiaDemo/canvas.ts toPublicCanvas), falling back to the built-in official page.
 * Returns null - and the prompt stays exactly as it was - when nothing relevant is found, the base is empty or anything
 * fails: grounding is an improvement, never a requirement (that is what AIA_REQUIRE_KNOWLEDGE is for).
 */
import { TOOL_KEYS } from '../aiaDemo/canvas';
import { getKnowledgeIndex, searchKnowledge } from '../knowledgeBase';
import type { SearchHit } from '../knowledgeBase';
import { scrubPersonalData } from '../knowledgeBase/textTerms';

export const GROUNDING_TOP_K = 4;
export const EXCERPT_MAX_CHARS = 700;
const MIN_SCORE = 0.3;
const PER_DOCUMENT = 2;

export interface GroundingExcerpt {
  n: number;
  title: string;
  /** OFFICIAL_INSTALL | OFFICIAL_DOCS | TUTORIAL | AI_TOOL | MANUAL_UPLOAD */
  type: string;
  text: string;
  toolKey: string | null;
}

export interface Grounding {
  excerpts: GroundingExcerpt[];
  /** Aia tool keys whose verified official install page is known (a module may set exactly such a toolKey). */
  verifiedInstallTools: string[];
  mode: 'hybrid' | 'keyword';
}

/**
 * `query` may be several short texts (the learner's goal, this turn's message, the module title ...): each is searched on its own
 * and the best score per chunk wins. One long joined query would dilute the keyword score (a chunk is scored by the SHARE of query
 * words it contains), so a longer message would push a perfectly matching document below MIN_SCORE.
 */
export async function retrieveGrounding(
  query: string | readonly string[],
  // `onFailure` is told when the lookup itself broke (the result is then null just like "nothing found"): the strict gate must not read an outage as a gap.
  options: { topK?: number; onFailure?: (err: unknown) => void } = {},
): Promise<Grounding | null> {
  const parts = (typeof query === 'string' ? [query] : [...query]).map((part) => scrubPersonalData(part, 400)).filter(Boolean);
  if (parts.length === 0) return null;
  const topK = options.topK ?? GROUNDING_TOP_K;
  try {
    const results = await Promise.all(parts.map((part) => searchKnowledge(part, { topK: topK * 4, minScore: MIN_SCORE })));
    const mode: Grounding['mode'] = results.some((result) => result.mode === 'hybrid') ? 'hybrid' : 'keyword';
    const best = new Map<string, SearchHit>();
    for (const hit of results.flatMap((result) => result.hits)) {
      // A vector-only hit that does not pass the coverage rule (no shared word, cosine below VECTOR_COVER_THRESHOLD) is not "verified knowledge".
      if (hit.keyword <= 0 && !hit.relevant) continue;
      const key = hit.entry.chunkId ?? `${hit.entry.documentId}:${hit.entry.content.slice(0, 60)}`;
      const seen = best.get(key);
      if (!seen || hit.score > seen.score) best.set(key, hit);
    }
    const hits = [...best.values()].sort((a, b) => b.score - a.score);
    // The cap is per DOCUMENT (= per file name): a 20-part upload must not fill every excerpt slot.
    const perDocument = new Map<string, number>();
    const picked = hits.filter((hit) => {
      const used = perDocument.get(hit.entry.sourceFilename) ?? 0;
      if (used >= PER_DOCUMENT) return false;
      perDocument.set(hit.entry.sourceFilename, used + 1);
      return true;
    }).slice(0, topK);
    if (picked.length === 0) return null;
    const index = await getKnowledgeIndex();
    const known = new Set<string>(TOOL_KEYS);
    const verifiedInstallTools = [...new Set(picked.map((hit) => hit.entry.toolKey).filter((key): key is string => !!key && known.has(key) && index.installUrls.has(key)))];
    return {
      mode,
      verifiedInstallTools,
      excerpts: picked.map((hit, i) => ({ n: i + 1, title: hit.entry.title, type: hit.entry.resourceType, text: hit.entry.content.slice(0, EXCERPT_MAX_CHARS), toolKey: hit.entry.toolKey })),
    };
  } catch (err) {
    console.warn('[aiaKnowledge] grounding failed, answering without excerpts:', err instanceof Error ? err.message : err);
    options.onFailure?.(err);
    return null;
  }
}
