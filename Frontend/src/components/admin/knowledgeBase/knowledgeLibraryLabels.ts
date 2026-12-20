// Knowledge library (admin -> AIA -> knowledge centre, sources tab): the words the admin sees and the small pure helpers behind the folder tree.
// Plain Georgian strings like the rest of the library. Pure (no imports) so it runs under `node --test`. Also the trash details
// (reason, date, replacing version, last check) of the versioned library (Backend services/knowledgeBase/versioning.ts).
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

/** "ვერსია 3" for a document that replaced earlier versions; nothing for a first version. */
export function versionBadge(version: number | null | undefined): string | null {
  return version && version > 1 ? `ვერსია ${version}` : null;
}

export interface TrashInfoSource {
  status: DocStatus;
  trashedReason: string | null;
  trashedAt: string | null;
  lastCheckedAt: string | null;
  supersededBy: { title: string; version: number } | null;
}

/** The lines the trash shows under a document: why it is there, since when, what replaced it, when its source was last checked. */
export function trashInfoLines(doc: TrashInfoSource, locale = 'ka-GE'): string[] {
  if (doc.status !== 'ARCHIVED') return [];
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale);
  const lines = [`მიზეზი: ${doc.trashedReason?.trim() || 'მიზეზი მითითებული არ არის'}`];
  if (doc.trashedAt) lines.push(`ურნაში გადავიდა: ${date(doc.trashedAt)}`);
  if (doc.supersededBy) lines.push(`ჩაანაცვლა: „${doc.supersededBy.title}“ (ვერსია ${doc.supersededBy.version})`);
  if (doc.lastCheckedAt) lines.push(`წყაროს ბოლო შემოწმება: ${date(doc.lastCheckedAt)}`);
  return lines;
}

const VIDEO_HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'vimeo.com', 'tiktok.com', 'dailymotion.com', 'twitch.tv', 'rutube.ru', 'vk.com', 'fb.watch', 'loom.com', 'wistia.com'];

/** A third-party video page: the admin sees only its domain as the note's origin, never a link to open or embed. */
export function isVideoPlatformUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase().replace(/^www\.|^m\./, '');
    return VIDEO_HOSTS.some((video) => host === video || host.endsWith(`.${video}`));
  } catch {
    return false;
  }
}

export interface FreshnessSummaryInput {
  checked: number;
  broken: Array<{ sourceFilename: string }>;
  trashed?: string[];
  trashedDetails?: Array<{ sourceFilename: string; reason: string }>;
  updated?: Array<{ sourceFilename: string; version: number }>;
  changedNotUpdated?: string[];
  /** The hygiene queue after the run: broken / outdated / duplicate material is listed in the "problem materials" block, not here. */
  issues?: { open: number } | null;
}

/**
 * The short message after "შეამოწმე განახლებები": what was checked, how many problems wait in the "პრობლემური მასალები" block,
 * what went to the trash on its own (superseded versions, third-party media) and what got a new version. An older server without
 * the queue (no `issues`) still gets the list of broken links.
 */
export function freshnessSummary(r: FreshnessSummaryInput): { tone: 'ok' | 'warn'; text: string } {
  const parts = [r.checked === 0 ? 'შესამოწმებელი ბმულიანი დოკუმენტი არ არის.' : `შემოწმდა ${r.checked} დოკუმენტი.`];
  const broken = [...new Set(r.broken.map((b) => b.sourceFilename))];
  if (r.issues) parts.push(r.issues.open > 0 ? `პრობლემური მასალები: ${r.issues.open} - იხილეთ ქვემოთ და გადაწყვიტეთ, რა გადავიდეს ურნაში.` : 'პრობლემური მასალა არ მოიძებნა.');
  else if (broken.length) parts.push(`გაფუჭებული ბმული: ${broken.join(', ')}.`);
  else if (r.checked > 0) parts.push('ყველა ბმული მუშაობს.');
  const trashed = r.trashedDetails ?? (r.trashed ?? []).map((sourceFilename) => ({ sourceFilename, reason: '' }));
  if (trashed.length) parts.push(`ურნაში გადავიდა: ${trashed.map((t) => (t.reason ? `${t.sourceFilename} (${t.reason})` : t.sourceFilename)).join(', ')}.`);
  if (r.updated?.length) parts.push(`წყარო შეიცვალა - ახალი ვერსია მოლოდინშია: ${r.updated.map((u) => `${u.sourceFilename} (ვერსია ${u.version})`).join(', ')}.`);
  if (r.changedNotUpdated?.length) parts.push(`წყარო შეიცვალა, ახალი ვერსია შემდეგ შემოწმებაზე შეიქმნება: ${r.changedNotUpdated.join(', ')}.`);
  // With the queue the problems have their own block below: only what happened without the admin (trash, pending versions) warns.
  return { tone: (!r.issues && broken.length) || trashed.length || r.changedNotUpdated?.length ? 'warn' : 'ok', text: parts.join(' ') };
}

/** The message after a file was uploaded again: same text, or a new version with the old one in the trash. */
export function uploadOutcomeText(name: string, result: { outcome?: 'CREATED' | 'NEW_VERSION' | 'DUPLICATE'; version?: number }): string {
  if (result.outcome === 'DUPLICATE') return `ტექსტი იგივეა - ახალი ვერსია არ შეიქმნა: ${name}.`;
  if (result.outcome === 'NEW_VERSION') return `განახლდა: ${name} (ვერსია ${result.version ?? '?'}). წინა ვერსია ურნაშია - „ჩანაცვლდა განახლებული ვერსიით“.`;
  return `აიტვირთა: ${name}.`;
}
