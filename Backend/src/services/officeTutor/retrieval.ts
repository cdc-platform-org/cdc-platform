/**
 * Office Tutor knowledge retrieval: hybrid search over OfficeTutorChunk.
 *  - keywords: BM25 (reused from courseMentorAgent/retrieval.ts), always available, costs nothing;
 *  - vectors: cosine with the question's embedding when the platform embedding deployment is set
 *    (AZURE_OPENAI_EMBEDDING_DEPLOYMENT) and the chunk has a vector — 0.6 * cosine + 0.4 * keyword.
 * The corpus is small (hundreds of chunks), so it is loaded into memory for 10 minutes; ingestion
 * calls clearOfficeTutorIndex(). Excel function names are boosted: "VLOOKUP" should find VLookup.
 */
import { prisma } from '../../lib/prisma';
import { cosineSimilarity, keywordScores, tokenize } from '../courseMentorAgent/retrieval';
import { embedTexts, isEmbeddingConfigured } from '../courseMentorAgent/embeddings';

export interface KnowledgeHit {
  chunkId: string;
  title: string;
  url: string;
  app: string;
  text: string;
  score: number;
}

interface IndexChunk {
  id: string;
  title: string;
  url: string;
  app: string;
  text: string;
  embedding: number[];
  terms: Map<string, number>;
  length: number;
}
interface Index {
  loadedAt: number;
  chunks: IndexChunk[];
  docFreq: Map<string, number>;
  avgLength: number;
}

const TTL_MS = 10 * 60_000;
let cached: Index | null = null;

export function clearOfficeTutorIndex(): void {
  cached = null;
}

export function buildIndex(rows: Array<{ id: string; title: string; url: string; app: string; text: string; embedding: number[] }>): Index {
  const docFreq = new Map<string, number>();
  const chunks = rows.map((r) => {
    // The title counts twice: "VLookup" in the heading is the strongest signal for a function page.
    const tokens = tokenize(`${r.title} ${r.title} ${r.text}`);
    const terms = new Map<string, number>();
    for (const t of tokens) terms.set(t, (terms.get(t) ?? 0) + 1);
    for (const t of terms.keys()) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    return { ...r, terms, length: tokens.length };
  });
  return { loadedAt: Date.now(), chunks, docFreq, avgLength: chunks.reduce((s, c) => s + c.length, 0) / (chunks.length || 1) };
}

async function loadIndex(): Promise<Index> {
  if (cached && Date.now() - cached.loadedAt < TTL_MS) return cached;
  const rows = await prisma.officeTutorChunk.findMany({
    select: { id: true, text: true, embedding: true, doc: { select: { title: true, sourceUrl: true, app: true } } },
    orderBy: [{ docId: 'asc' }, { position: 'asc' }],
  });
  cached = buildIndex(rows.map((r) => ({ id: r.id, text: r.text, embedding: r.embedding, title: r.doc.title, url: r.doc.sourceUrl, app: r.doc.app })));
  return cached;
}

/** Pure ranking (tested): keyword scores normalised to 0..1, blended with cosine where a vector exists. */
export function rankChunks(index: Index, query: string, app: string, k: number, queryVector: number[] | null): KnowledgeHit[] {
  const pool = index.chunks.map((c, i) => ({ c, i })).filter(({ c }) => app === 'other' || c.app === app);
  if (!pool.length) return [];
  const terms = tokenize(query);
  const kw = keywordScores(terms, { chunks: pool.map(({ c }) => c), docFreq: index.docFreq, avgLength: index.avgLength } as never);
  const maxKw = Math.max(...kw, 0);
  const scored = pool.map(({ c }, j) => {
    const kwNorm = maxKw > 0 ? kw[j] / maxKw : 0;
    const cos = queryVector && c.embedding.length ? Math.max(0, cosineSimilarity(queryVector, c.embedding)) : null;
    const score = cos === null ? kwNorm : 0.6 * cos + 0.4 * kwNorm;
    return { chunkId: c.id, title: c.title, url: c.url, app: c.app, text: c.text, score };
  });
  // Weak matches are noise in the prompt: keep only hits with some keyword overlap or a real vector match.
  return scored
    .filter((h) => h.score >= 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

export async function searchKnowledge(query: string, app: string, k: number): Promise<KnowledgeHit[]> {
  const index = await loadIndex();
  if (!index.chunks.length) return [];
  let vector: number[] | null = null;
  if (isEmbeddingConfigured() && index.chunks.some((c) => c.embedding.length)) {
    try {
      [vector] = await embedTexts([query]);
    } catch {
      vector = null; // search never breaks because of the vectors
    }
  }
  return rankChunks(index, query, app, k, vector);
}

export async function knowledgeCounts(): Promise<{ docs: number; chunks: number; embedded: number }> {
  const [docs, chunks, embedded] = await Promise.all([
    prisma.officeTutorDoc.count(),
    prisma.officeTutorChunk.count(),
    prisma.officeTutorChunk.count({ where: { NOT: { embedding: { isEmpty: true } } } }),
  ]);
  return { docs, chunks, embedded };
}
