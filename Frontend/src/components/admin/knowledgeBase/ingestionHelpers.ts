// Knowledge ingestion panel (admin -> AIA -> knowledge centre, sources tab): reading the admin's Bulk Import JSON before it is sent,
// and the folder staleness choices. Pure (no imports) so it runs under `node --test`; the server checks everything again
// (Backend schemas/knowledgeLibrarySchemas.ts bulkImportSchema, services/knowledgeCurator/bulkImport.ts).

export const BULK_MAX_ITEMS = 50;

export interface BulkItemDraft {
  title: string;
  folderId?: string;
  folderSlug?: string;
  content?: string;
  originUrl?: string;
  topic?: string;
  resourceType?: 'OFFICIAL_INSTALL' | 'OFFICIAL_DOCS' | 'TUTORIAL' | 'AI_TOOL' | 'MANUAL_UPLOAD';
  stage?: 'VERIFIED' | 'PENDING';
}

const RESOURCE_TYPES = ['OFFICIAL_INSTALL', 'OFFICIAL_DOCS', 'TUTORIAL', 'AI_TOOL', 'MANUAL_UPLOAD'] as const;

export const BULK_EXAMPLE = `[
  { "title": "Next.js-ის ინსტალაცია", "folderSlug": "programming-web", "originUrl": "https://nextjs.org/docs/app/getting-started/installation.md" },
  { "title": "Figma-ს ფენები", "folderSlug": "design-graphics", "content": "ფენები (Layers) არის ...", "stage": "PENDING" }
]`;

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** The items of a pasted list (a JSON array, or {"items": [...]}), or the first reason it cannot be sent. */
export function parseBulkJson(input: string): { items: BulkItemDraft[]; error: string | null } {
  let raw: unknown;
  try {
    raw = JSON.parse(input);
  } catch {
    return { items: [], error: 'JSON ვერ წაიკითხა - შეამოწმეთ ბრჭყალები, მძიმეები და ფრჩხილები.' };
  }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : null;
  if (!list) return { items: [], error: 'საჭიროა მასივი: [{ "title": "...", "folderSlug": "...", "content": "..." ან "originUrl": "https://..." }].' };
  if (list.length === 0) return { items: [], error: 'სია ცარიელია.' };
  if (list.length > BULK_MAX_ITEMS) return { items: [], error: `ერთ იმპორტში მაქსიმუმ ${BULK_MAX_ITEMS} ჩანაწერია; დაყავით სია.` };
  const items: BulkItemDraft[] = [];
  for (const [index, entry] of list.entries()) {
    const n = index + 1;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { items: [], error: `ჩანაწერი ${n}: უნდა იყოს ობიექტი { ... }.` };
    const row = entry as Record<string, unknown>;
    const title = text(row.title);
    if (!title || title.length < 2) return { items: [], error: `ჩანაწერი ${n}: სათაური (title) აკლია.` };
    const folderSlug = text(row.folderSlug) ?? text(row.folder);
    const folderId = text(row.folderId);
    if (!folderSlug && !folderId) return { items: [], error: `ჩანაწერი ${n}: მიუთითეთ საქაღალდე (folderSlug).` };
    const content = text(row.content);
    const originUrl = text(row.originUrl) ?? text(row.url);
    if (!content && !originUrl) return { items: [], error: `ჩანაწერი ${n}: საჭიროა ტექსტი (content) ან ოფიციალური გვერდი (originUrl).` };
    const resourceType = RESOURCE_TYPES.find((type) => type === row.resourceType);
    const stage = row.stage === 'VERIFIED' || row.stage === 'PENDING' ? row.stage : undefined;
    items.push({ title: title.slice(0, 160), ...(folderSlug ? { folderSlug } : {}), ...(folderId ? { folderId } : {}), ...(content ? { content } : {}), ...(originUrl ? { originUrl } : {}), ...(text(row.topic) ? { topic: text(row.topic) } : {}), ...(resourceType ? { resourceType } : {}), ...(stage ? { stage } : {}) });
  }
  return { items, error: null };
}

/** How long a folder's material stays fresh before it goes to the trash as "მოძველებული მასალა" (null = never). */
export const STALENESS_CHOICES: Array<{ days: number | null; label: string }> = [
  { days: null, label: 'არასდროს' },
  { days: 90, label: '3 თვე' },
  { days: 180, label: '6 თვე' },
  { days: 365, label: '1 წელი' },
  { days: 730, label: '2 წელი' },
];

/** The words of one bulk / discovery outcome. */
export const OUTCOME_LABEL: Record<'CREATED' | 'NEW_VERSION' | 'DUPLICATE' | 'FAILED', string> = {
  CREATED: 'დაემატა',
  NEW_VERSION: 'ახალი ვერსია',
  DUPLICATE: 'უკვე არსებობს',
  FAILED: 'ვერ დაემატა',
};
