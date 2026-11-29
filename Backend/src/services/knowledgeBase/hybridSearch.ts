/**
 * Knowledge base - hybrid search: keywords + vector similarity + folder filter.
 * Exports: VECTOR_COVER_THRESHOLD, cosine, embedQuery, rankEntries, searchKnowledge, SearchHit, SearchOptions, SearchResult.
 *
 * Two arms over the entries of the public index (knowledgeIndex.ts, PUBLISHED + PUBLIC only):
 *  - keywords: the share of the query's key words (word stems, Georgian endings stripped) a chunk contains;
 *  - vectors: cosine similarity between the query's Azure OpenAI embedding and the chunk's, which is what lets a
 *    question in any of the nine languages find Georgian or English material.
 * A chunk with a vector scores 0.6 * normalised cosine + 0.4 * keyword share; a chunk without one scores its keyword
 * share alone. When the embedding service is not configured or fails, every chunk is scored by keywords only
 * (`mode: 'keyword'`) - search never breaks because of the vectors. `folderIds` / `folderSlugs` limit the search to
 * folders. Query embeddings are cached for a few minutes so a chat does not pay for the same question twice.
 */
import { embedTexts, isEmbeddingConfigured } from '../courseMentorAgent/embeddings';
import { IndexEntry, getKnowledgeIndex } from './knowledgeIndex';
import { passageMatches, topicTerms } from './textTerms';

/** Cosine similarity at which a chunk counts as being "about" the query even without a shared word. */
export const VECTOR_COVER_THRESHOLD = 0.42;
const VECTOR_WEIGHT = 0.6;
const KEYWORD_WEIGHT = 0.4;
const EMBED_TIMEOUT_MS = 8_000;
const QUERY_CACHE_TTL_MS = 5 * 60_000;
const QUERY_CACHE_MAX = 200;

export interface SearchHit {
  entry: IndexEntry;
  score: number;
  /** Share of the query's key words the chunk contains (0..1). */
  keyword: number;
  /** Cosine similarity, or null when the chunk or the query has no vector. */
  vector: number | null;
  /** The chunk is about the query: a keyword match by the topic rule, or a vector at or above VECTOR_COVER_THRESHOLD. */
  relevant: boolean;
}

export interface SearchOptions {
  topK?: number;
  folderIds?: string[];
  folderSlugs?: string[];
  /** Hits below this combined score are dropped (default 0.25). */
  minScore?: number;
  /** false = never call the embedding service (keywords only). */
  useVectors?: boolean;
  /** true = return only chunks that are about the query (`relevant`), whatever their score. */
  relevantOnly?: boolean;
}

export interface SearchResult {
  hits: SearchHit[];
  mode: 'hybrid' | 'keyword';
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

const queryCache = new Map<string, { vector: number[]; at: number }>();

/** The query's embedding, or null when embeddings are not configured, slow or failing (the caller falls back to keywords). */
export async function embedQuery(text: string): Promise<number[] | null> {
  const query = text.trim().slice(0, 1500);
  if (!query || !isEmbeddingConfigured()) return null;
  const cached = queryCache.get(query);
  if (cached && Date.now() - cached.at < QUERY_CACHE_TTL_MS) return cached.vector;
  try {
    const [vector] = await Promise.race([
      embedTexts([query]),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('embedding timeout')), EMBED_TIMEOUT_MS).unref()),
    ]);
    if (!vector || vector.length === 0) return null;
    if (queryCache.size >= QUERY_CACHE_MAX) queryCache.delete(queryCache.keys().next().value as string);
    queryCache.set(query, { vector, at: Date.now() });
    return vector;
  } catch (err) {
    console.warn('[knowledgeBase] query embedding failed, using keywords only:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Pure ranking over entries (tested without a database). */
export function rankEntries(entries: readonly IndexEntry[], query: { terms: readonly string[]; vector: readonly number[] | null }, options: SearchOptions = {}): SearchHit[] {
  const { topK = 5, folderIds, folderSlugs, minScore = 0.25 } = options;
  const hits: SearchHit[] = [];
  for (const entry of entries) {
    if (folderIds?.length && !(entry.folderId && folderIds.includes(entry.folderId))) continue;
    if (folderSlugs?.length && !(entry.folderSlug && folderSlugs.includes(entry.folderSlug))) continue;
    const matched = query.terms.filter((term) => entry.stems.has(term)).length;
    const keyword = query.terms.length > 0 ? matched / query.terms.length : 0;
    // A vector made by another embedding deployment (different length) cannot be compared: treat the chunk as keyword-only, not as "cosine 0".
    const vector = query.vector && entry.embedding.length === query.vector.length ? cosine(query.vector, entry.embedding) : null;
    const score = vector === null ? keyword : VECTOR_WEIGHT * Math.min(1, Math.max(0, (vector - 0.15) / 0.5)) + KEYWORD_WEIGHT * keyword;
    const relevant = passageMatches(query.terms, entry.stems) || (vector !== null && vector >= VECTOR_COVER_THRESHOLD);
    if (options.relevantOnly ? relevant : score >= minScore || relevant) hits.push({ entry, score, keyword, vector, relevant });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}

export async function searchKnowledge(query: string, options: SearchOptions = {}): Promise<SearchResult> {
  const terms = topicTerms(query);
  const [index, vector] = await Promise.all([getKnowledgeIndex(), options.useVectors === false ? Promise.resolve(null) : embedQuery(query)]);
  if (terms.length === 0 && !vector) return { hits: [], mode: 'keyword' };
  return { hits: rankEntries(index.entries, { terms, vector }, options), mode: vector ? 'hybrid' : 'keyword' };
}
