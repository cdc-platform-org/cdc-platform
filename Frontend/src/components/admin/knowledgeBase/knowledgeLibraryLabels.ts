// Knowledge library (admin -> AIA -> knowledge centre, sources tab): the words the admin sees and the small pure helpers behind the folder tree.
// Plain Georgian strings like the rest of the library. Pure (no imports) so it runs under `node --test`.
export type DocStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type DocVisibility = 'PUBLIC' | 'INTERNAL' | 'AI_ONLY';
export type DocType = 'OFFICIAL_INSTALL' | 'OFFICIAL_DOCS' | 'TUTORIAL' | 'AI_TOOL' | 'MANUAL_UPLOAD';
export type LinkStateName = 'none' | 'unverified' | 'verified' | 'broken';

// The admin speaks of three validation stages; they are the stored statuses (Backend services/knowledgeBase/lifecycle.ts).
export const STATUS_LABEL: Record<DocStatus, string> = {
  PUBLISHED: 'VERIFIED · დადასტურებული',
  DRAFT: 'PENDING · მოლოდინში',
  ARCHIVED: 'TRASH · ურნაში',
};

export const VISIBILITY_LABEL: Record<DocVisibility, string> = {
  PUBLIC: 'PUBLIC · საჯარო',
  INTERNAL: 'INTERNAL · მხოლოდ ადმინისთვის',
  AI_ONLY: 'AI ONLY · ტრენერის თანხმობით',
};

export const TYPE_LABEL: Record<DocType, string> = {
  OFFICIAL_INSTALL: 'ინსტალაცია',
  OFFICIAL_DOCS: 'დოკუმენტაცია',
  TUTORIAL: 'სასწავლო მასალა',
  AI_TOOL: 'AI ინსტრუმენტი',
  MANUAL_UPLOAD: 'ატვირთული ფაილი',
};

/** The filter tabs of the library: what the admin may want to look at. "All" and INTERNAL leave the trash out; it has its own tab. */
export const VIEW_TABS = [
  { key: 'ALL', label: 'ყველა' },
  { key: 'PUBLISHED', label: 'VERIFIED · დადასტურებული' },
  { key: 'DRAFT', label: 'PENDING · მოლოდინში' },
  { key: 'INTERNAL', label: 'INTERNAL' },
  { key: 'ARCHIVED', label: 'ურნა' },
] as const;
export type ViewKey = (typeof VIEW_TABS)[number]['key'];

/** The API filter of a tab (INTERNAL is a visibility, the others are statuses). */
export function filterOfView(view: ViewKey): { status?: DocStatus; visibility?: DocVisibility } {
  if (view === 'PUBLISHED') return { status: 'PUBLISHED' };
  if (view === 'DRAFT') return { status: 'DRAFT' };
  if (view === 'ARCHIVED') return { status: 'ARCHIVED' };
  if (view === 'INTERNAL') return { visibility: 'INTERNAL' };
  return {};
}

/** Whether a document belongs in a tab: the API filter above, plus "nothing from the trash" outside the trash tab. */
export function inView(view: ViewKey, doc: { status: DocStatus }): boolean {
  return view === 'ARCHIVED' ? doc.status === 'ARCHIVED' : doc.status !== 'ARCHIVED';
}

export interface FolderLike {
  id: string;
  parentId: string | null;
  sortOrder: number;
  nameKa: string;
}

/** Folders in tree order (parents before their children, siblings by sortOrder then name) with their depth; a broken parent link is treated as a root. */
export function orderFolders<T extends FolderLike>(folders: readonly T[]): Array<{ folder: T; depth: number }> {
  const ids = new Set(folders.map((f) => f.id));
  const byParent = new Map<string | null, T[]>();
  for (const folder of folders) {
    const parent = folder.parentId && ids.has(folder.parentId) && folder.parentId !== folder.id ? folder.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), folder]);
  }
  const sorted = (list: T[] = []) => [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.nameKa.localeCompare(b.nameKa));
  const out: Array<{ folder: T; depth: number }> = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const folder of sorted(byParent.get(parent))) {
      if (seen.has(folder.id)) continue; // a loop in the data never hangs the page
      seen.add(folder.id);
      out.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  // Folders that are only reachable through a loop still appear (as roots), so nothing silently disappears.
  for (const folder of folders) {
    if (!seen.has(folder.id)) {
      seen.add(folder.id);
      out.push({ folder, depth: 0 });
    }
  }
  return out;
}

/** The badge text of a document's links: verified (with the date), broken, never verified, or nothing to verify. */
export function linkBadge(state: LinkStateName, checkedAt: string | null, locale = 'ka-GE'): { text: string; tone: 'green' | 'red' | 'gray' | null } {
  const date = checkedAt ? new Date(checkedAt).toLocaleDateString(locale) : '';
  if (state === 'verified') return { text: `ბმული გადამოწმებულია${date ? ` · ${date}` : ''}`, tone: 'green' };
  if (state === 'broken') return { text: `ბმული გაფუჭდა${date ? ` · ბოლო შემოწმება ${date}` : ''}`, tone: 'red' };
  if (state === 'unverified') return { text: 'ბმული გადაუმოწმებელია', tone: 'gray' };
  return { text: '', tone: null };
}

/** "3/5": how many of a document's chunks have a vector, and what to do when some do not. */
export function embeddingText(chunks: { total: number; embedded: number }): string {
  if (chunks.total === 0) return 'ინდექსი ჯერ არ არის';
  return chunks.embedded === chunks.total ? `ვექტორები: ${chunks.embedded}/${chunks.total}` : `ვექტორები: ${chunks.embedded}/${chunks.total} (დააჭირეთ „ინდექსის განახლებას“)`;
}
