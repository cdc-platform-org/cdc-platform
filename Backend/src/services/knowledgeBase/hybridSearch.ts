/**
 * Knowledge base - hybrid search: keywords + vector similarity + folder filter.
 * Exports: VECTOR_COVER_THRESHOLD, CONTEXT_WEIGHT, cosine, idf, queryWeights, embedQuery, rankEntries, searchKnowledge, SearchHit, SearchOptions, SearchResult.
 *
 * Two arms over the entries of the public index (knowledgeIndex.ts, PUBLISHED + PUBLIC only), both CONTEXTUAL - a chunk is
 * searched together with its document title and folder path (chunkContext.ts, Anthropic's "contextual retrieval"):
 *  - keywords: BM25 over word stems (Georgian endings stripped), with binary term frequency (k1 = 0: chunks are capped
 *    at 1,400 characters, so repeating a word says little) and divided by the query's total IDF, so it stays a 0..1 share
 *    in which a rare word of the query counts more than a common one. A query word found only in the chunk's context
 *    (title / folder) counts CONTEXT_WEIGHT;
 *  - vectors: cosine similarity between the query's Azure OpenAI embedding and the chunk's (embedded WITH its context),
 *    which is what lets a question in any of the nine languages find Georgian or English material.
 * A chunk with a vector scores 0.6 * normalised cosine + 0.4 * keyword; a chunk without one scores its keyword alone
 * (a convex combination of normalised scores - it keeps the 0..1 scale that minScore and the callers' thresholds use).
 * Postgres full-text search is not used for the keyword arm: it has no Georgian dictionary, our stemmer does. When the embedding service is not configured or fails, every chunk is scored by keywords only
 * (`mode: 'keyword'`) - search never breaks because of the vectors. `folderIds` / `folderSlugs` limit the search to
 * folders. Query embeddings are cached for a few minutes so a chat does not pay for the same question twice.
 */
import { embedTexts, isEmbeddingConfigured } from '../courseMentorAgent/embeddings';
import { IndexEntry, getKnowledgeIndex } from './knowledgeIndex';
import { requiredTerms, topicTerms } from './textTerms';

/** Cosine similarity at which a chunk counts as being "about" the query even without a shared word. */
export const VECTOR_COVER_THRESHOLD = 0.42;
const VECTOR_WEIGHT = 0.6;
const KEYWORD_WEIGHT = 0.4;
/** Weight of a query word that the chunk's context (title / folder) holds but its text does not. */
export const CONTEXT_WEIGHT = 0.5;
const EMBED_TIMEOUT_MS = 8_000;
const QUERY_CACHE_TTL_MS = 5 * 60_000;
const QUERY_CACHE_MAX = 200;

export interface SearchHit {
  entry: IndexEntry;
  score: number;
  /** IDF-weighted share of the query's key words the chunk (or, at CONTEXT_WEIGHT, its context) contains (0..1). */
  keyword: number;
  /** Cosine similarity, or null when the chunk or the query has no vector. */
  vector: number | null;
  /**
   * The chunk is about the query: a keyword match by the topic rule (requiredTerms, context words included but at least one
   * word in the chunk text itself), or a vector at or above VECTOR_COVER_THRESHOLD.
   */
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

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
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

/** BM25's IDF (the Lucene form, never negative) of a word that `df` of `n` chunks contain (a df below 1 is read as 1). */
export function idf(df: number, n: number): number {
  const d = Math.max(1, df);
  return Math.log(1 + (Math.max(n, d) - d + 0.5) / (d + 0.5));
}

/**
 * The weight of each query word: its IDF over the searched chunks. A word NO chunk contains (a typo, a word in another
 * language) says nothing about which chunk is better, yet its IDF would be the highest of all and push every chunk under
 * minScore ("Figma Grafikdesign" would score a Figma chunk ~0.2). It still counts as missing from every chunk, but with
 * the average weight of the query's known words - so that chunk scores 0.5, exactly the plain share it had before.
 */
export function queryWeights(docFrequencies: readonly number[], n: number): number[] {
  const known = docFrequencies.filter((df) => df > 0).map((df) => idf(df, n));
  const fallback = known.length > 0 ? known.reduce((sum, w) => sum + w, 0) / known.length : 1;
  return docFrequencies.map((df) => (df > 0 ? idf(df, n) : fallback));
}

/** Pure ranking over entries (tested without a database). */
export function rankEntries(entries: readonly IndexEntry[], query: { terms: readonly string[]; vector: ArrayLike<number> | null }, options: SearchOptions = {}): SearchHit[] {
  const { topK = 5, folderIds, folderSlugs, minScore = 0.25 } = options;
  const candidates = entries.filter(
    (entry) =>
      !(folderIds?.length && !(entry.folderId && folderIds.includes(entry.folderId))) &&
      !(folderSlugs?.length && !(entry.folderSlug && folderSlugs.includes(entry.folderSlug)))
  );
  // IDF over the searched chunks; a word counts as present in a chunk when its text or its context holds it.
  const weights = queryWeights(query.terms.map((term) => candidates.filter((entry) => entry.stems.has(term) || entry.contextStems.has(term)).length), candidates.length);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  const needed = requiredTerms(query.terms.length);
  const hits: SearchHit[] = [];
  for (const entry of candidates) {
    let inText = 0;
    let inContext = 0;
    let weighted = 0;
    query.terms.forEach((term, i) => {
      if (entry.stems.has(term)) {
        inText++;
        weighted += weights[i];
      } else if (entry.contextStems.has(term)) {
        inContext++;
        weighted += CONTEXT_WEIGHT * weights[i];
      }
    });
    const keyword = totalWeight > 0 ? weighted / totalWeight : 0;
    // A vector made by another embedding deployment (different length) cannot be compared: treat the chunk as keyword-only, not as "cosine 0".
    const vector = query.vector && entry.embedding.length === query.vector.length ? cosine(query.vector, entry.embedding) : null;
    const score = vector === null ? keyword : VECTOR_WEIGHT * Math.min(1, Math.max(0, (vector - 0.15) / 0.5)) + KEYWORD_WEIGHT * keyword;
    // Context words help a chunk pass the topic rule, but a chunk whose own text holds none of the query's words is never "about" it by keywords.
    const keywordMatch = query.terms.length > 0 && inText > 0 && inText + inContext >= needed;
    const relevant = keywordMatch || (vector !== null && vector >= VECTOR_COVER_THRESHOLD);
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
