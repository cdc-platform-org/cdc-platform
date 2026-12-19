/**
 * Knowledge base - chunks and embeddings of PUBLISHED documents (the vector arm's data).
 * Exports: EMBED_BATCH_LIMIT, EmbedResult, rebuildChunks, embedPendingChunks, indexDocument, reindexPublished.
 *
 * A document row (up to ~4000 characters) is cut into retrieval chunks (chunking.ts, cdc_knowledge_chunks) and each
 * chunk gets an Azure OpenAI embedding (AZURE_OPENAI_EMBEDDING_DEPLOYMENT, courseMentorAgent/embeddings.ts; stored as
 * Float[] - the project has no pgvector, see docs/AIA_RAG_RETRIEVAL.md). What is embedded is the chunk WITH its context line
 * (document title + folder path, chunkContext.ts - contextual retrieval); the stored chunk text stays the author's words.
 * embeddingModel holds the deployment AND the context version (embeddingTag): a vector made by another deployment or an
 * older context version counts as pending and is re-embedded, while it keeps serving searches until then.
 * Only PUBLISHED + PUBLIC documents are ever embedded: a draft costs nothing
 * until an admin publishes it. Everything is best effort: when the embedding deployment is not configured or fails, the
 * chunks stay without vectors and keyword search keeps finding them; "reindex" can be run again at any time. One call
 * embeds at most EMBED_BATCH_LIMIT chunks, so a backfill is a few calls, never one unbounded bill.
 */
import { prisma } from '../../lib/prisma';
import { AZURE_OPENAI_EMBEDDING_DEPLOYMENT } from '../../utils/env';
import { embedTexts, isEmbeddingConfigured } from '../courseMentorAgent/embeddings';
import { chunkContext, contextualEmbeddingInput, embeddingTag } from './chunkContext';
import { estimateTokens, splitIntoChunks } from './chunking';
import { clearKnowledgeIndex } from './knowledgeIndex';

export const EMBED_BATCH_LIMIT = 300;
const EMBED_SAVE_BATCH = 32;
const MAX_FILES_PER_REINDEX = 200;

export interface EmbedResult {
  embedded: number;
  /** Chunks of published, public documents that still have no vector. */
  remaining: number;
  configured: boolean;
  failed: boolean;
}

const PUBLIC_PUBLISHED = { status: 'PUBLISHED', visibility: 'PUBLIC' } as const;

/** Replaces the chunk rows of every row of one document (no vectors yet). Returns how many chunks it made. */
export async function rebuildChunks(sourceFilename: string): Promise<number> {
  const rows = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename }, select: { id: true, content: true }, orderBy: { chunkIndex: 'asc' } });
  if (rows.length === 0) return 0;
  const data = rows.flatMap((row) => splitIntoChunks(row.content).map((content, chunkIndex) => ({ documentId: row.id, chunkIndex, content, embedding: [] as number[], tokenCount: estimateTokens(content) })));
  // skipDuplicates: a double-clicked "Publish" runs this twice at once; the second insert hits (documentId, chunkIndex) and must not turn a committed publish into a 500.
  await prisma.$transaction([prisma.cdcKnowledgeChunk.deleteMany({ where: { documentId: { in: rows.map((row) => row.id) } } }), prisma.cdcKnowledgeChunk.createMany({ data, skipDuplicates: true })]);
  clearKnowledgeIndex();
  return data.length;
}

/** Embeds up to `limit` chunks that have no vector yet (optionally only those of one document). */
export async function embedPendingChunks(limit: number = EMBED_BATCH_LIMIT, sourceFilename?: string): Promise<EmbedResult> {
  // "Pending" = no vector yet, OR a vector from another embedding deployment (its length may differ from the query's) or from an older
  // context version (chunkContext.ts). `not` never matches NULL in SQL, so a vector with no tag is listed on its own.
  const tag = embeddingTag(AZURE_OPENAI_EMBEDDING_DEPLOYMENT);
  const pending = { OR: [{ embedding: { isEmpty: true } }, { embeddingModel: null }, { embeddingModel: { not: tag } }] };
  const where = { ...pending, document: { ...PUBLIC_PUBLISHED, ...(sourceFilename ? { sourceFilename } : {}) } };
  if (!isEmbeddingConfigured()) return { embedded: 0, remaining: await prisma.cdcKnowledgeChunk.count({ where }), configured: false, failed: false };
  const rows = await prisma.cdcKnowledgeChunk.findMany({
    where,
    select: { id: true, content: true, document: { select: { title: true, sourceFilename: true, folder: { select: { nameKa: true, nameEn: true, parent: { select: { nameKa: true, nameEn: true } } } } } } },
    orderBy: [{ documentId: 'asc' }, { chunkIndex: 'asc' }],
    take: Math.max(1, Math.min(limit, EMBED_BATCH_LIMIT)),
  });
  let embedded = 0;
  let failed = false;
  // Saved after EVERY sub-batch: a failure late in a 300-chunk run keeps the vectors already paid for. The write is conditional (still pending),
  // so a chunk that an admin edit deleted meanwhile, or that a parallel run already filled, is skipped instead of failing the whole batch.
  for (let from = 0; from < rows.length; from += EMBED_SAVE_BATCH) {
    const part = rows.slice(from, from + EMBED_SAVE_BATCH);
    try {
      const vectors = await embedTexts(part.map((row) => contextualEmbeddingInput(chunkContext(row.document), row.content)));
      if (vectors.length !== part.length) throw new Error('The embedding service returned a different number of vectors than texts.');
      await Promise.all(part.map((row, i) => prisma.cdcKnowledgeChunk.updateMany({ where: { id: row.id, ...pending }, data: { embedding: vectors[i], embeddingModel: tag } })));
      embedded += part.length;
    } catch (err) {
      failed = true;
      console.warn('[knowledgeBase] embedding failed, chunks stay keyword-only:', err instanceof Error ? err.message : err);
      break;
    }
  }
  if (embedded > 0) clearKnowledgeIndex();
  return { embedded, remaining: await prisma.cdcKnowledgeChunk.count({ where }), configured: true, failed };
}

/** After a document was published or edited: chunk it and fill in its vectors (best effort). */
export async function indexDocument(sourceFilename: string, options: { embed?: boolean } = {}): Promise<{ chunks: number; embedding: 'done' | 'pending' | 'unavailable' }> {
  const chunks = await rebuildChunks(sourceFilename);
  if (options.embed === false) return { chunks, embedding: 'pending' };
  const result = await embedPendingChunks(EMBED_BATCH_LIMIT, sourceFilename);
  if (!result.configured || result.failed) return { chunks, embedding: 'unavailable' };
  return { chunks, embedding: result.remaining === 0 ? 'done' : 'pending' };
}

/** The admin "reindex" button: chunk published documents that have no chunk rows yet, then embed one batch. */
export async function reindexPublished(limit: number = EMBED_BATCH_LIMIT): Promise<EmbedResult & { chunkedDocuments: number }> {
  const missing = await prisma.cdcKnowledgeDocument.findMany({ where: { ...PUBLIC_PUBLISHED, chunks: { none: {} } }, select: { sourceFilename: true }, distinct: ['sourceFilename'], take: MAX_FILES_PER_REINDEX });
  for (const { sourceFilename } of missing) await rebuildChunks(sourceFilename);
  return { chunkedDocuments: missing.length, ...(await embedPendingChunks(limit)) };
}
