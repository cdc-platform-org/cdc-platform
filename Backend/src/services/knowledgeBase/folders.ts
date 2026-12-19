/**
 * Knowledge base - the folder tree of the library (admin -> bot knowledge).
 * Exports: FolderNode, DEFAULT_FOLDER_SLUG, listFolders, createFolder, updateFolder, slugify, folderIdBySlug.
 *
 * Six standard folders are seeded by the migration; admins can add folders (optionally under another one), rename
 * them and move documents between them (documents.ts). Folders are never deleted here: a document always has a
 * home, and "uncategorized" is the fallback. The counts shown next to a folder are DOCUMENTS (a document is all rows
 * of one sourceFilename), split by status; INTERNAL documents are counted separately so an admin sees at a glance
 * what is not public.
 */
import { prisma } from '../../lib/prisma';
import { clearKnowledgeIndex } from './knowledgeIndex';
import { KnowledgeLibraryError } from './errors';

export const DEFAULT_FOLDER_SLUG = 'uncategorized';

export interface FolderNode {
  id: string;
  slug: string;
  nameKa: string;
  nameEn: string;
  parentId: string | null;
  description: string | null;
  sortOrder: number;
  /** Documents not confirmed for this many days go to the trash as "მოძველებული მასალა" (knowledgeCurator/freshness.ts); null = never. */
  stalenessDays: number | null;
  counts: { published: number; draft: number; archived: number; internal: number };
}

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

/** "Design & Graphics" -> "design-graphics"; empty for a name with no ASCII letters or digits. */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export async function folderIdBySlug(slug: string): Promise<string | null> {
  return (await prisma.knowledgeFolder.findUnique({ where: { slug }, select: { id: true } }))?.id ?? null;
}

export async function listFolders(): Promise<FolderNode[]> {
  const [folders, rows] = await Promise.all([
    prisma.knowledgeFolder.findMany({ orderBy: [{ sortOrder: 'asc' }, { nameKa: 'asc' }] }),
    prisma.cdcKnowledgeDocument.findMany({ select: { sourceFilename: true, folderId: true, status: true, visibility: true }, distinct: ['sourceFilename'] }),
  ]);
  const fallbackId = folders.find((folder) => folder.slug === DEFAULT_FOLDER_SLUG)?.id ?? null;
  const counts = new Map<string, FolderNode['counts']>();
  for (const row of rows) {
    const id = row.folderId ?? fallbackId;
    if (!id) continue;
    const entry = counts.get(id) ?? { published: 0, draft: 0, archived: 0, internal: 0 };
    if (row.visibility === 'INTERNAL') entry.internal++;
    if (row.status === 'PUBLISHED') entry.published++;
    else if (row.status === 'DRAFT') entry.draft++;
    else entry.archived++;
    counts.set(id, entry);
  }
  return folders.map((folder) => ({
    id: folder.id,
    slug: folder.slug,
    nameKa: folder.nameKa,
    nameEn: folder.nameEn,
    parentId: folder.parentId,
    description: folder.description,
    sortOrder: folder.sortOrder,
    stalenessDays: folder.stalenessDays,
    counts: counts.get(folder.id) ?? { published: 0, draft: 0, archived: 0, internal: 0 },
  }));
}

async function uniqueSlug(base: string): Promise<string> {
  const root = base || `folder-${Math.random().toString(16).slice(2, 8)}`;
  for (let n = 0; n < 50; n++) {
    const candidate = n === 0 ? root : `${root}-${n + 1}`;
    if (!(await prisma.knowledgeFolder.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export async function createFolder(input: { nameKa: string; nameEn?: string; parentId?: string | null; description?: string | null }): Promise<FolderNode> {
  const nameKa = clip(input.nameKa, 80);
  const nameEn = clip(input.nameEn ?? '', 80) || nameKa;
  if (!nameKa) throw new KnowledgeLibraryError('NAME_REQUIRED', 'A folder needs a name.');
  if (input.parentId && !(await prisma.knowledgeFolder.findUnique({ where: { id: input.parentId }, select: { id: true } }))) throw new KnowledgeLibraryError('PARENT_NOT_FOUND', 'The parent folder does not exist.', 404);
  const maxOrder = await prisma.knowledgeFolder.aggregate({ _max: { sortOrder: true }, where: { slug: { not: DEFAULT_FOLDER_SLUG } } });
  const folder = await prisma.knowledgeFolder.create({
    data: { slug: await uniqueSlug(slugify(nameEn)), nameKa, nameEn, parentId: input.parentId ?? null, description: input.description ? clip(input.description, 300) : null, sortOrder: Math.min((maxOrder._max.sortOrder ?? 0) + 10, 890) },
  });
  clearKnowledgeIndex();
  return { id: folder.id, slug: folder.slug, nameKa: folder.nameKa, nameEn: folder.nameEn, parentId: folder.parentId, description: folder.description, sortOrder: folder.sortOrder, stalenessDays: folder.stalenessDays, counts: { published: 0, draft: 0, archived: 0, internal: 0 } };
}

export async function updateFolder(id: string, patch: { nameKa?: string; nameEn?: string; description?: string | null; sortOrder?: number; parentId?: string | null; stalenessDays?: number | null }): Promise<void> {
  const folder = await prisma.knowledgeFolder.findUnique({ where: { id }, select: { id: true, slug: true } });
  if (!folder) throw new KnowledgeLibraryError('NOT_FOUND', 'No such folder.', 404);
  const data: { nameKa?: string; nameEn?: string; description?: string | null; sortOrder?: number; parentId?: string | null; stalenessDays?: number | null } = {};
  if (patch.nameKa !== undefined) {
    data.nameKa = clip(patch.nameKa, 80);
    if (!data.nameKa) throw new KnowledgeLibraryError('NAME_REQUIRED', 'A folder needs a name.');
  }
  if (patch.nameEn !== undefined) data.nameEn = clip(patch.nameEn, 80) || undefined;
  if (patch.description !== undefined) data.description = patch.description ? clip(patch.description, 300) : null;
  if (patch.sortOrder !== undefined) data.sortOrder = Math.max(0, Math.min(999, Math.round(patch.sortOrder)));
  if (patch.stalenessDays !== undefined) {
    // Aia's hub folders are never aged (their entries are checked by link, not by age).
    if (folder.slug.startsWith('aia-') && patch.stalenessDays !== null) throw new KnowledgeLibraryError('HUB_FOLDER', 'Aia\'s hub folders do not age.');
    data.stalenessDays = patch.stalenessDays === null ? null : Math.max(1, Math.min(3650, Math.round(patch.stalenessDays)));
  }
  if (patch.parentId !== undefined) {
    if (patch.parentId === id) throw new KnowledgeLibraryError('CYCLE', 'A folder cannot be its own parent.');
    if (patch.parentId) {
      // Walk up from the new parent: meeting this folder on the way would make a loop.
      let cursor: string | null = patch.parentId;
      for (let depth = 0; cursor && depth < 20; depth++) {
        if (cursor === id) throw new KnowledgeLibraryError('CYCLE', 'A folder cannot be moved under its own subfolder.');
        const parent: { parentId: string | null } | null = await prisma.knowledgeFolder.findUnique({ where: { id: cursor }, select: { parentId: true } });
        if (!parent) throw new KnowledgeLibraryError('PARENT_NOT_FOUND', 'The parent folder does not exist.', 404);
        cursor = parent.parentId;
      }
    }
    data.parentId = patch.parentId;
  }
  await prisma.knowledgeFolder.update({ where: { id }, data });
  clearKnowledgeIndex();
}
