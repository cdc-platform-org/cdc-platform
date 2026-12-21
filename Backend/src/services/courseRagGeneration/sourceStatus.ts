/**
 * Course generation from knowledge sources - what became of the documents a preview, a lesson or a video was written from.
 * Exports: SourceState, CitedDocument, SourceStatus, resolveSources, lessonSourceStatus.
 *
 * Read from the database, not from the index cache (which another server instance may hold for up to a minute), so a document an admin
 * just removed is out at once. A document is found by its row id first: a new version takes over the file NAME and the older one is
 * renamed to "<name>~v<n>" while it keeps serving (knowledgeBase/versioning.ts), but ids never change.
 *   live                 the cited version is published and public
 *   pending_replacement  the same, and a newer version waits for an admin's check: the cited one is still valid and still used
 *   replaced             the cited version is in the trash, a newer verified version of the same document is used instead
 *   removed              nothing published is left of it (trash, deleted for good, draft, internal or AI-only): never used
 */
import { prisma } from '../../lib/prisma';
import { CourseRagError } from './types';

export type SourceState = 'live' | 'pending_replacement' | 'replaced' | 'removed';
/** `documentId` null = known by name only (a document picked in the editor). */
export interface CitedDocument { sourceKey: string; documentId: string | null }
export interface SourceStatus extends CitedDocument {
  state: SourceState;
  /** File name that serves the document now; null when removed. */
  servedBy: string | null;
}

const ROW = { id: true, sourceFilename: true, status: true, visibility: true, canonicalKey: true, version: true } as const;
type Row = { id: string; sourceFilename: string; status: string; visibility: string; canonicalKey: string | null; version: number };
/** The stable name behind "<name>~v<n>" (versioning.ts): finds the family of an older version whose own row was deleted for good. */
const stableName = (sourceKey: string) => sourceKey.replace(/~v\d+(-\d+)?$/, '');
const isLive = (row: Row) => row.status === 'PUBLISHED' && row.visibility === 'PUBLIC';

/** `liveRows`: every published row behind the documents, row id -> the name it has now. */
export async function resolveSources(cited: readonly CitedDocument[]): Promise<{ statuses: SourceStatus[]; liveRows: Map<string, string> }> {
  const unique = [...new Map(cited.map((c) => [`${c.documentId ?? ''}|${c.sourceKey}`, c])).values()];
  if (unique.length === 0) return { statuses: [], liveRows: new Map() };
  const ids = unique.flatMap((c) => (c.documentId ? [c.documentId] : []));
  const direct: Row[] = await prisma.cdcKnowledgeDocument.findMany({ where: { OR: [{ id: { in: ids } }, { sourceFilename: { in: unique.flatMap((c) => [c.sourceKey, stableName(c.sourceKey)]) } }] }, select: ROW });
  const keys = [...new Set(direct.flatMap((r) => (r.canonicalKey ? [r.canonicalKey] : [])))];
  const family: Row[] = keys.length ? await prisma.cdcKnowledgeDocument.findMany({ where: { canonicalKey: { in: keys } }, select: ROW }) : [];
  const rows = [...new Map([...direct, ...family].map((r) => [r.id, r])).values()];

  const statuses = unique.map((c): SourceStatus => {
    const own = rows.find((r) => r.id === c.documentId);
    const named = (name: string) => rows.find((r) => r.sourceFilename === name);
    const key = (own ?? named(c.sourceKey) ?? named(stableName(c.sourceKey)))?.canonicalKey;
    const relatives = rows.filter((r) => r.sourceFilename === c.sourceKey || (key && r.canonicalKey === key));
    const serving = own && isLive(own) ? own : relatives.filter(isLive).sort((a, b) => b.version - a.version)[0];
    if (!serving) return { ...c, state: 'removed', servedBy: null };
    if (c.documentId !== null && serving.id !== c.documentId) return { ...c, state: 'replaced', servedBy: serving.sourceFilename };
    const pending = relatives.some((r) => r.status === 'DRAFT' && r.sourceFilename !== serving.sourceFilename && r.version > serving.version);
    return { ...c, state: pending ? 'pending_replacement' : 'live', servedBy: serving.sourceFilename };
  });

  const names = [...new Set(statuses.flatMap((s) => (s.servedBy ? [s.servedBy] : [])))];
  const live = names.length
    ? await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename: { in: names }, status: 'PUBLISHED', visibility: 'PUBLIC' }, select: { id: true, sourceFilename: true } })
    : [];
  return { statuses, liveRows: new Map(live.map((r) => [r.id, r.sourceFilename])) };
}

/** For the editor: the current state of every document one lesson cites ([] for a lesson not built from knowledge sources). */
export async function lessonSourceStatus(lessonId: string): Promise<SourceStatus[]> {
  const lesson = await prisma.lesson.findUnique({ where: { id: lessonId }, select: { generatedContent: true } });
  if (!lesson) throw new CourseRagError(404, 'Lesson not found.', 'LESSON_NOT_FOUND');
  const draft = (lesson.generatedContent as { ragDraft?: { sources?: unknown } } | null)?.ragDraft;
  const sources = Array.isArray(draft?.sources) ? (draft.sources as { sourceKey?: unknown; documentId?: unknown }[]) : [];
  const cited = sources.flatMap((s) => (typeof s?.sourceKey === 'string' ? [{ sourceKey: s.sourceKey, documentId: typeof s.documentId === 'string' ? s.documentId : null }] : []));
  return (await resolveSources(cited)).statuses;
}
