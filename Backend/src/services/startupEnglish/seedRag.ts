/**
 * Flagship "Startup English" course seed - the RAG part: the knowledge-hub documents (with title / url / sourceType /
 * moduleSlug / verifiedAt) and the AI teacher's own source documents made from the same text.
 * Idempotent: a hub document is found by its file name, a teacher source by a "startup-english:<key>:<hash>" note,
 * so an unchanged source is not chunked (or embedded) again.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { embedPendingChunks, rebuildChunks } from '../knowledgeBase/embeddingIndex';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
import { STARTUP_ENGLISH_FOLDER } from '../knowledgeBase/startupEnglishSeed';
import { processDocument } from '../courseMentorAgent/documentIngestion';
import { clearRetrievalCache } from '../courseMentorAgent/retrieval';
import type { SourceLinkCheck } from './linkCheck';
import type { CourseSource } from './types';

export interface RagEntry { source: CourseSource; text: string }

export const hubFileName = (key: string) => `startup-english/flagship/${key}.md`;
const NOTE = 'startup-english:';
const hashOf = (text: string) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);

async function folderId(): Promise<string> {
  const existing = await prisma.knowledgeFolder.findUnique({ where: { slug: STARTUP_ENGLISH_FOLDER.slug }, select: { id: true } });
  if (existing) return existing.id;
  const { parentSlug, ...folder } = STARTUP_ENGLISH_FOLDER;
  const parent = await prisma.knowledgeFolder.findUnique({ where: { slug: parentSlug }, select: { id: true } });
  return (await prisma.knowledgeFolder.create({ data: { ...folder, parentId: parent?.id ?? null }, select: { id: true } })).id;
}

/** Writes the hub documents. A source whose link failed is kept as DRAFT (never served), a trashed one stays trashed. */
export async function upsertHubDocuments(entries: RagEntry[], checks: Map<string, SourceLinkCheck>): Promise<void> {
  const folder = await folderId();
  const now = new Date();
  for (const { source, text } of entries) {
    const check = source.url ? checks.get(source.key) : undefined;
    const ok = source.url ? check?.ok === true : true;
    const data = {
      content: text,
      title: source.title,
      sourceUrl: source.url,
      sourceDomain: source.url ? new URL(source.url).hostname : null,
      sourceType: source.sourceType,
      moduleSlug: source.moduleSlug,
      resourceType: 'TUTORIAL' as const,
      // Quiz banks hold the answers: never on the public knowledge list or in the visitor chat.
      visibility: source.sourceType === 'quiz_bank' ? ('INTERNAL' as const) : ('PUBLIC' as const),
      ...(ok ? { verifiedAt: check?.checkedAt ?? now } : {}),
      freshnessCheckedAt: check?.checkedAt ?? now,
    };
    const sourceFilename = hubFileName(source.key);
    const existing = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename, chunkIndex: 0 }, select: { id: true, content: true, status: true, _count: { select: { chunks: true } } } });
    if (!existing) {
      await prisma.cdcKnowledgeDocument.create({
        data: { ...data, sourceFilename, chunkIndex: 0, totalChunks: 1, folderId: folder, status: ok ? 'PUBLISHED' : 'DRAFT' },
      });
    } else {
      // An admin's ARCHIVED (trash) decision wins; otherwise the status follows the link check.
      await prisma.cdcKnowledgeDocument.update({ where: { id: existing.id }, data: { ...data, ...(existing.status === 'ARCHIVED' ? {} : { status: ok ? 'PUBLISHED' : 'DRAFT' }) } });
      if (existing.content === text && existing._count.chunks) continue;
    }
    await rebuildChunks(sourceFilename);
    await embedPendingChunks(undefined, sourceFilename); // no-op without an embedding deployment
  }
  clearKnowledgeIndex();
}

/** The AI teacher's sources. Returns key -> chunk ids (in order), what the lessons link to. */
export async function syncTeacherSources(mentorCourseId: string, entries: RagEntry[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const existing = await prisma.mentorSourceDocument.findMany({ where: { courseId: mentorCourseId, note: { startsWith: NOTE } }, select: { id: true, note: true, status: true } });
  const keep = new Set<string>();
  for (const { source, text } of entries) {
    const note = `${NOTE}${source.key}:${hashOf(text)}`;
    let id = existing.find((d) => d.note === note && d.status === 'READY')?.id;
    if (!id) {
      const created = await prisma.mentorSourceDocument.create({
        data: { courseId: mentorCourseId, filename: source.title.slice(0, 250), mimeType: 'text/plain', sizeBytes: Buffer.byteLength(text), sourceUrl: source.url, status: 'PROCESSING' },
        select: { id: true },
      });
      await processDocument(created.id, mentorCourseId, { kind: 'text', text });
      const done = await prisma.mentorSourceDocument.update({ where: { id: created.id }, data: { note }, select: { status: true, error: true } });
      if (done.status !== 'READY') throw new Error(`Source "${source.key}" could not be indexed: ${done.error ?? done.status}`);
      id = created.id;
    }
    keep.add(id);
    const chunks = await prisma.mentorSourceChunk.findMany({ where: { documentId: id }, orderBy: { position: 'asc' }, select: { id: true } });
    out.set(source.key, chunks.map((c) => c.id));
  }
  // Older versions of changed sources, and sources that left the catalogue.
  await prisma.mentorSourceDocument.deleteMany({ where: { id: { in: existing.filter((d) => !keep.has(d.id)).map((d) => d.id) } } });
  clearRetrievalCache(mentorCourseId);
  return out;
}

/** Chunk ids for a lesson: the first chunk of every source first (the tutor reads only the first few), then the rest. */
export function lessonChunkIds(keys: string[], chunks: Map<string, string[]>): string[] {
  const lists = keys.map((k) => chunks.get(k) ?? []);
  return [...lists.map((l) => l[0]), ...lists.flatMap((l) => l.slice(1))].filter((id): id is string => !!id);
}
