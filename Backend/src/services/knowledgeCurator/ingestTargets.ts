/**
 * Knowledge curator - where imported and distilled notes may be filed (one folder lookup per run).
 * Exports: TargetFolder, FolderIndex, loadFolderIndex, REGISTRY_FOLDER_SLUGS, hash8, packRows.
 *
 * A note goes to a library folder chosen by the admin (by id or slug). Aia's reserved hub folders (aia-tools / aia-links / aia-media)
 * are never a target: they hold the hub's own entries (knowledgeBase/hubEntries.ts). A subfolder such as "Full-Stack Web Development"
 * belongs to the registry subject of its nearest standard ancestor (programming-web), which is what discovery reads.
 */
import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma';
import type { FolderSlug } from './sourceRegistry';

export const REGISTRY_FOLDER_SLUGS: readonly FolderSlug[] = ['design-graphics', 'programming-web', 'video-audio-3d', 'ai-tools', 'business-office'];

export interface TargetFolder {
  id: string;
  slug: string;
  nameKa: string;
  /** The standard subject folder of the registry this folder belongs to (itself or an ancestor), or null. */
  registrySlug: FolderSlug | null;
}

export interface FolderIndex {
  /** null = no such folder, or one of Aia's hub folders. */
  resolve: (ref: { folderId?: string | null; folderSlug?: string | null }) => TargetFolder | null;
  /** Folder slugs the model may suggest (hub folders left out). */
  slugs: string[];
}

const isHubSlug = (slug: string) => slug.startsWith('aia-');

export async function loadFolderIndex(): Promise<FolderIndex> {
  const folders = await prisma.knowledgeFolder.findMany({ select: { id: true, slug: true, nameKa: true, parentId: true } });
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const registrySlugOf = (id: string): FolderSlug | null => {
    let cursor = byId.get(id);
    for (let depth = 0; cursor && depth < 12; depth++) {
      if ((REGISTRY_FOLDER_SLUGS as readonly string[]).includes(cursor.slug)) return cursor.slug as FolderSlug;
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return null;
  };
  return {
    resolve: ({ folderId, folderSlug }) => {
      const folder = folderId ? byId.get(folderId) : folderSlug ? folders.find((f) => f.slug === folderSlug) : undefined;
      if (!folder || isHubSlug(folder.slug)) return null;
      return { id: folder.id, slug: folder.slug, nameKa: folder.nameKa, registrySlug: registrySlugOf(folder.id) };
    },
    slugs: folders.map((folder) => folder.slug).filter((slug) => !isHubSlug(slug)),
  };
}

export const hash8 = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 8);

/** Text -> knowledge-base rows: one row up to 6000 characters (still editable by hand), else paragraphs packed into ~4000. */
export function packRows(text: string): string[] {
  const clean = text.trim();
  if (clean.length <= 6000) return clean ? [clean] : [];
  const rows: string[] = [];
  let current = '';
  for (const paragraph of clean.split(/\n{2,}/)) {
    for (let rest = paragraph; rest.length > 0; ) {
      const piece = rest.slice(0, 4000);
      rest = rest.slice(4000);
      if (current && current.length + piece.length + 2 > 4000) {
        rows.push(current);
        current = '';
      }
      current = current ? `${current}\n\n${piece}` : piece;
    }
  }
  if (current) rows.push(current);
  return rows;
}
