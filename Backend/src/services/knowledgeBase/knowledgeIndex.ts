/**
 * Knowledge base - the in-memory index everything reads (hybrid search, Aia's coverage check, grounded answers).
 * Exports: IndexEntry, KnowledgeIndex, getKnowledgeIndex, peekKnowledgeIndex, clearKnowledgeIndex, officialInstallUrlFor.
 *
 * What goes in `entries`: ONLY documents with status PUBLISHED and visibility PUBLIC - a DRAFT, an ARCHIVED or an INTERNAL
 * document can never reach a student, the homepage assistant or Aia through this index. `assistantEntries` holds the
 * PUBLISHED + AI_ONLY documents (trainer material shared by consent); only the course assistant reads it. One entry per retrieval
 * chunk (cdc_knowledge_chunks); a published document that has no chunk rows yet (older uploads, before the first
 * reindex) is cut into chunks in memory, so keyword search keeps working without a backfill.
 * Each entry also carries the word stems of its CONTEXT (document title + folder path, chunkContext.ts), which the keyword
 * arm matches with half weight (contextual BM25), and its vector as a Float32Array: half the memory of a number[]
 * (1536 dimensions = 6 KB instead of 12 KB per chunk), and cosine needs no more precision than that.
 * Verified install pages: a tool key maps to its officialInstallUrl only when the link is https on an allow-listed
 * host AND was verified and not found broken since (see knowledgeCurator/freshness.ts).
 * The index is cached for a minute; ONE shared load serves every caller that arrives on a cold cache, and every
 * change of a document, a folder or an embedding clears it (clearKnowledgeIndex) at once - a load that started
 * before such a change can never put its older picture back.
 */
import type { KnowledgeResourceType } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { isOfficialUrlForTool } from '../knowledgeCurator/sourceRegistry';
import { contextWords } from './chunkContext';
import { splitIntoChunks } from './chunking';
import { stemSet } from './textTerms';

export interface IndexEntry {
  /** null = a chunk derived in memory (the document has no chunk rows yet). */
  chunkId: string | null;
  documentId: string;
  sourceFilename: string;
  title: string;
  folderId: string | null;
  folderSlug: string | null;
  resourceType: KnowledgeResourceType;
  toolKey: string | null;
  content: string;
  stems: ReadonlySet<string>;
  /** Stems of the chunk's context (document title + folder names) that the chunk text itself does not contain. */
  contextStems: ReadonlySet<string>;
  /** Empty when the chunk is not embedded yet. */
  embedding: ArrayLike<number>;
}

export interface KnowledgeIndex {
  entries: IndexEntry[];
  /** PUBLISHED + AI_ONLY documents: for the course assistant only (courseAssistant/sources.ts). */
  assistantEntries: IndexEntry[];
  /** Aia tool key -> verified official install page. */
  installUrls: ReadonlyMap<string, string>;
  loadedAt: number;
}

const CACHE_TTL_MS = 60_000;
const PUBLIC_PUBLISHED = { status: 'PUBLISHED', visibility: 'PUBLIC' } as const;

let cache: KnowledgeIndex | null = null;
let loading: Promise<KnowledgeIndex> | null = null;
let generation = 0;

export function clearKnowledgeIndex(): void {
  cache = null;
  loading = null; // a load that is running now may hold the old documents: the next caller starts a fresh one
  generation++;
}

/** The cached index when it is fresh, else null (for callers that cannot wait). */
export function peekKnowledgeIndex(): KnowledgeIndex | null {
  return cache && Date.now() - cache.loadedAt < CACHE_TTL_MS ? cache : null;
}

/** The verified official install page of an Aia tool (needs a loaded index), or null. */
export function officialInstallUrlFor(toolKey: string | null | undefined): string | null {
  if (!toolKey) return null;
  return peekKnowledgeIndex()?.installUrls.get(toolKey) ?? null;
}

async function loadIndex(): Promise<KnowledgeIndex> {
  const [rows, chunkRows] = await Promise.all([
    prisma.cdcKnowledgeDocument.findMany({
      where: { status: 'PUBLISHED', visibility: { in: ['PUBLIC', 'AI_ONLY'] } },
      select: {
        visibility: true,
        id: true,
        sourceFilename: true,
        content: true,
        title: true,
        folderId: true,
        folder: { select: { slug: true, nameKa: true, nameEn: true, parent: { select: { nameKa: true, nameEn: true } } } },
        resourceType: true,
        toolKey: true,
        officialInstallUrl: true,
        verifiedAt: true,
        freshnessCheckedAt: true,
      },
      orderBy: [{ sourceFilename: 'asc' }, { chunkIndex: 'asc' }],
    }),
    prisma.cdcKnowledgeChunk.findMany({
      where: { document: PUBLIC_PUBLISHED },
      select: { id: true, documentId: true, content: true, embedding: true },
      orderBy: [{ documentId: 'asc' }, { chunkIndex: 'asc' }],
    }),
  ]);

  const documents = rows.filter((doc) => doc.visibility === 'PUBLIC');
  const assistantEntries: IndexEntry[] = rows
    .filter((doc) => doc.visibility === 'AI_ONLY')
    // The title of such a copy is the trainer's file name, so it is not carried along.
    .flatMap((doc) =>
      splitIntoChunks(doc.content).map((content) => ({
        chunkId: null, documentId: doc.id, sourceFilename: doc.sourceFilename, title: '', folderId: doc.folderId, folderSlug: null,
        resourceType: doc.resourceType, toolKey: null, content, stems: stemSet(content), contextStems: new Set<string>(), embedding: [],
      }))
    );

  const chunksOf = new Map<string, typeof chunkRows>();
  for (const row of chunkRows) chunksOf.set(row.documentId, [...(chunksOf.get(row.documentId) ?? []), row]);

  const entries: IndexEntry[] = [];
  const installs: Array<{ toolKey: string; url: string; verifiedAt: Date }> = [];
  for (const doc of documents) {
    const context = stemSet(contextWords(doc));
    const withContext = (content: string) => {
      const stems = stemSet(content);
      return { content, stems, contextStems: new Set([...context].filter((stem) => !stems.has(stem))) };
    };
    const base = {
      documentId: doc.id,
      sourceFilename: doc.sourceFilename,
      title: doc.title ?? doc.sourceFilename,
      folderId: doc.folderId,
      folderSlug: doc.folder?.slug ?? null,
      resourceType: doc.resourceType,
      toolKey: doc.toolKey,
    };
    const stored = chunksOf.get(doc.id);
    if (stored && stored.length > 0) {
      for (const chunk of stored) entries.push({ ...base, chunkId: chunk.id, ...withContext(chunk.content), embedding: Float32Array.from(chunk.embedding) });
    } else {
      for (const content of splitIntoChunks(doc.content)) entries.push({ ...base, chunkId: null, ...withContext(content), embedding: [] });
    }
    const linkOk = doc.verifiedAt !== null && !(doc.freshnessCheckedAt && doc.freshnessCheckedAt > doc.verifiedAt);
    if (doc.toolKey && doc.officialInstallUrl && linkOk && doc.verifiedAt && isOfficialUrlForTool(doc.toolKey, doc.officialInstallUrl)) {
      installs.push({ toolKey: doc.toolKey, url: doc.officialInstallUrl, verifiedAt: doc.verifiedAt });
    }
  }
  // Several documents for one tool: the most recently verified page wins.
  const installUrls = new Map<string, string>();
  for (const item of installs.sort((a, b) => a.verifiedAt.getTime() - b.verifiedAt.getTime())) installUrls.set(item.toolKey, item.url);
  return { entries, assistantEntries, installUrls, loadedAt: Date.now() };
}

export function getKnowledgeIndex(): Promise<KnowledgeIndex> {
  const fresh = peekKnowledgeIndex();
  if (fresh) return Promise.resolve(fresh);
  if (loading) return loading;
  const startedIn = generation;
  const load = loadIndex().then((index) => {
    if (startedIn === generation) cache = index;
    return index;
  });
  loading = load;
  const done = () => {
    if (loading === load) loading = null;
  };
  load.then(done, done);
  return load;
}
