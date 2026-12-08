/**
 * Ready-made course agent - which knowledge-hub documents a course may be built from, and their text.
 * Exports: VerifiedDocument, isVerifiedStatus, folderSubtreeIds, loadVerifiedDocuments, hashDocument, MAX_SOURCE_DOCUMENTS.
 *
 * VERIFIED = a document the admin approved in the knowledge library (admin -> AIA -> knowledge). Today that is status
 * PUBLISHED (KnowledgeDocStatus DRAFT / PUBLISHED / ARCHIVED); when the library gets its own VERIFIED / PENDING / TRASH
 * statuses, isVerifiedStatus is the ONE place to switch. A DRAFT (pending) or ARCHIVED (trash) document never reaches a course.
 * Only PUBLIC documents: a course's title, description and lesson titles are shown in the public catalog to people who
 * have not bought it, and INTERNAL material never leaves the admin panel (schema.prisma, KnowledgeVisibility). Teaching
 * INTERNAL material in paid courses would be an owner decision that changes that rule.
 * A document is all rows of one sourceFilename (knowledgeBase/documents.ts); every row must be verified.
 * Callers: build.ts, update.ts.
 */
import crypto from 'crypto';
import type { KnowledgeDocStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';

export const MAX_SOURCE_DOCUMENTS = 40;

export interface VerifiedDocument {
  sourceFilename: string;
  title: string;
  folderId: string | null;
  text: string;
  hash: string;
}

export function isVerifiedStatus(status: KnowledgeDocStatus): boolean {
  return status === 'PUBLISHED';
}

/** The picked folders and every folder below them (pure over the folder list). */
export function folderSubtreeIds(picked: readonly string[], folders: readonly { id: string; parentId: string | null }[]): string[] {
  const out = new Set(picked.filter((id) => folders.some((f) => f.id === id)));
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return [...out];
}

export function hashDocument(title: string, text: string): string {
  return crypto.createHash('sha256').update(`${title}\n${text}`).digest('hex');
}

/** Verified documents in the picked folders (with sub-folders) plus the single picked documents, oldest first. */
export async function loadVerifiedDocuments(selection: { folderIds: readonly string[]; sourceKeys: readonly string[] }): Promise<VerifiedDocument[]> {
  const folders = selection.folderIds.length ? await prisma.knowledgeFolder.findMany({ select: { id: true, parentId: true } }) : [];
  const folderIds = folderSubtreeIds(selection.folderIds, folders);
  if (folderIds.length === 0 && selection.sourceKeys.length === 0) return [];
  const rows = await prisma.cdcKnowledgeDocument.findMany({
    where: { OR: [...(folderIds.length ? [{ folderId: { in: folderIds } }] : []), ...(selection.sourceKeys.length ? [{ sourceFilename: { in: [...selection.sourceKeys] } }] : [])] },
    orderBy: [{ createdAt: 'asc' }, { chunkIndex: 'asc' }],
    select: { sourceFilename: true, chunkIndex: true, content: true, status: true, visibility: true, title: true, folderId: true },
  });
  const byKey = new Map<string, typeof rows>();
  for (const row of rows) byKey.set(row.sourceFilename, [...(byKey.get(row.sourceFilename) ?? []), row]);
  const docs: VerifiedDocument[] = [];
  for (const [key, parts] of byKey) {
    if (!parts.every((p) => isVerifiedStatus(p.status) && p.visibility === 'PUBLIC')) continue;
    const sorted = [...parts].sort((a, b) => a.chunkIndex - b.chunkIndex);
    const title = (sorted[0].title ?? key).slice(0, 250);
    const text = sorted.map((p) => p.content).join('\n\n').trim();
    if (!text) continue;
    docs.push({ sourceFilename: key, title, folderId: sorted[0].folderId, text, hash: hashDocument(title, text) });
  }
  return docs.slice(0, MAX_SOURCE_DOCUMENTS);
}
