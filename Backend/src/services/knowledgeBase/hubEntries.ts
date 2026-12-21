/**
 * Knowledge base - Aia's knowledge hub entries: platform TOOLS (workspaces), LINKS and MEDIA (videos, photos).
 * Exports: HUB_CATEGORIES, HUB_FOLDER_SLUGS, HubCategory, HubEntry, HubEntryInput, validateHubInput, listHubEntries, createHubEntry, updateHubEntry,
 *          setHubEntryStage, moveHubEntry, deleteHubEntry, renderHubContent, parseHubContent, trashDisallowedHubEntries.
 *
 * No new table: an entry is ONE row of cdc_knowledge_documents in a reserved folder (aia-tools / aia-links / aia-media,
 * created by the migration 20261208120000_aia_knowledge_hub and re-created here if missing). Its text is a fixed,
 * labelled template (renderHubContent) so the SAME row is what Aia retrieves (hybrid search over published + public
 * chunks: courses, lessons, mentor) and what the admin form edits (parseHubContent reads the fields back).
 * Stage (lifecycle.ts): VERIFIED = PUBLISHED (Aia reads it), PENDING = DRAFT, TRASH = ARCHIVED; deleting for good works only
 * from the trash (purgeDocument). Always PUBLIC: hub entries are
 * introductory material about the platform, never paid content.
 * Documents ("knowledge sources") stay in the normal library (documents.ts); the admin hub page shows both.
 * Media are CDC's OWN videos and photos only, and no entry may link a third-party video (mediaPolicy.ts, owner rule 2026-12-18):
 * what such a video teaches is distilled into a knowledge note instead (knowledgeCurator/distill.ts).
 * Callers: routes/admin/adminAiaHub.ts.
 */
import { randomBytes } from 'crypto';
import type { KnowledgeResourceType } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { createDocumentRows } from './documents';
import { TRASH_REASON } from './canonical';
import { KnowledgeStage, purgeDocument, stageOf, statusOfStage, trashDocument } from './lifecycle';
import { assertHubUrlAllowed, isSitePath } from './mediaPolicy';
import { indexDocument } from './embeddingIndex';
import { KnowledgeLibraryError } from './errors';
import { slugify } from './folders';
import { clearKnowledgeIndex } from './knowledgeIndex';

export const HUB_CATEGORIES = ['tools', 'links', 'media'] as const;
export type HubCategory = (typeof HUB_CATEGORIES)[number];
export type MediaKind = 'video' | 'image';

const FOLDERS: Record<HubCategory, { slug: string; nameKa: string; nameEn: string; sortOrder: number; type: KnowledgeResourceType }> = {
  tools: { slug: 'aia-tools', nameKa: 'აიას ინსტრუმენტები', nameEn: 'Aia tools', sortOrder: 910, type: 'AI_TOOL' },
  links: { slug: 'aia-links', nameKa: 'აიას ბმულები', nameEn: 'Aia links', sortOrder: 911, type: 'TUTORIAL' },
  media: { slug: 'aia-media', nameKa: 'აიას მედია (ვიდეო და ფოტო)', nameEn: 'Aia media (videos and photos)', sortOrder: 912, type: 'TUTORIAL' },
};
/** The reserved hub folders: workspace links and media, never teaching material (courseRagGeneration skips them). */
export const HUB_FOLDER_SLUGS: ReadonlySet<string> = new Set(Object.values(FOLDERS).map((f) => f.slug));
const ID_PREFIX = 'aia-hub/';

export interface HubEntryInput {
  title: string;
  /** A site path ("/dashboard/...") or an https:// address. */
  url: string;
  description: string;
  /** Courses / topics the entry fits (free text, also used as search keywords). */
  topics?: string;
  /** Media only. */
  mediaKind?: MediaKind;
  /** New entries made by an admin start VERIFIED unless chosen otherwise; an edit keeps the stage. */
  stage?: KnowledgeStage;
}

export interface HubEntry extends Required<Omit<HubEntryInput, 'mediaKind' | 'stage'>> {
  id: string;
  category: HubCategory;
  mediaKind: MediaKind | null;
  stage: KnowledgeStage;
  updatedAt: Date;
}

// ---------- the text template (pure) ----------

const LABEL = { type: 'Type', url: 'Address', topics: 'Fits courses and topics', about: 'About' } as const;
const TYPE_TEXT: Record<HubCategory, string> = { tools: 'CDC platform tool (workspace)', links: 'Link', media: 'Media' };

/** The searchable text of an entry. For a tool it ends with the hint that makes Aia offer it. */
export function renderHubContent(category: HubCategory, input: HubEntryInput): string {
  const type = category === 'media' ? `${TYPE_TEXT.media}: ${input.mediaKind === 'image' ? 'photo' : 'video'}` : TYPE_TEXT[category];
  const lines = [input.title.trim(), `${LABEL.type}: ${type}`, `${LABEL.url}: ${input.url.trim()}`];
  if (input.topics?.trim()) lines.push(`${LABEL.topics}: ${oneLine(input.topics)}`);
  lines.push(`${LABEL.about}: ${input.description.trim()}`);
  if (category === 'tools') lines.push(`When a learner's course, lesson or task is about these topics, suggest working in this tool at ${input.url.trim()} instead of installing an external program.`);
  return lines.join('\n');
}

/** Reads the fields back from a row written by renderHubContent (a hand-edited row degrades to "all text is the description"). */
export function parseHubContent(content: string): { url: string; topics: string; description: string; mediaKind: MediaKind | null } {
  const lines = content.split('\n');
  const value = (label: string) => lines.find((line) => line.startsWith(`${label}: `))?.slice(label.length + 2).trim() ?? '';
  const aboutAt = lines.findIndex((line) => line.startsWith(`${LABEL.about}: `));
  let description = content.trim();
  if (aboutAt >= 0) {
    const rest = [lines[aboutAt].slice(LABEL.about.length + 2), ...lines.slice(aboutAt + 1)];
    description = rest.filter((line) => !line.startsWith("When a learner's course")).join('\n').trim();
  }
  const type = value(LABEL.type);
  return { url: value(LABEL.url), topics: value(LABEL.topics), description, mediaKind: type.endsWith('photo') ? 'image' : type.endsWith('video') ? 'video' : null };
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

// ---------- validation ----------

const MAX = { title: 120, url: 500, description: 2000, topics: 400 };

export function validateHubInput(category: HubCategory, input: HubEntryInput): HubEntryInput {
  const title = oneLine(input.title ?? '');
  const url = (input.url ?? '').trim();
  const description = (input.description ?? '').trim();
  const topics = oneLine(input.topics ?? '');
  if (!title || title.length > MAX.title) throw new KnowledgeLibraryError('TITLE', `A title of 1-${MAX.title} characters is required.`);
  // A site path (one leading slash, never "//host" or "/\\host") or https: the address is shown to learners, so no javascript:, data: or http.
  if (url.length > MAX.url || !(isSitePath(url) || /^https:\/\/[^\s/\\]+[^\s\\]*$/i.test(url))) throw new KnowledgeLibraryError('URL', 'The address must be a site path (/...) or an https:// link.');
  if (!description || description.length > MAX.description) throw new KnowledgeLibraryError('DESCRIPTION', `A description of 1-${MAX.description} characters is required.`);
  if (topics.length > MAX.topics) throw new KnowledgeLibraryError('TOPICS', `Topics are at most ${MAX.topics} characters.`);
  assertHubUrlAllowed(`${ID_PREFIX}${category}/`, url); // media: first-party only; any category: never a third-party video
  const mediaKind = category === 'media' ? (input.mediaKind === 'image' ? 'image' : 'video') : undefined;
  return { title, url, description, topics, mediaKind, stage: input.stage };
}

// ---------- storage ----------

async function folderId(category: HubCategory): Promise<string> {
  const f = FOLDERS[category];
  const folder = await prisma.knowledgeFolder.upsert({
    where: { slug: f.slug },
    update: {},
    create: { slug: f.slug, nameKa: f.nameKa, nameEn: f.nameEn, sortOrder: f.sortOrder },
    select: { id: true },
  });
  return folder.id;
}

function categoryOf(id: string): HubCategory {
  const category = id.startsWith(ID_PREFIX) ? id.slice(ID_PREFIX.length).split('/')[0] : '';
  if (!(HUB_CATEGORIES as readonly string[]).includes(category)) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
  return category as HubCategory;
}

async function write(id: string, category: HubCategory, input: HubEntryInput, stage: KnowledgeStage): Promise<void> {
  await createDocumentRows({
    sourceFilename: id,
    chunks: [renderHubContent(category, input)],
    folderId: await folderId(category),
    status: statusOfStage(stage),
    visibility: 'PUBLIC',
    resourceType: FOLDERS[category].type,
    createdBy: 'ADMIN',
    title: input.title,
    sourceUrl: input.url,
  });
  // Best effort: keyword search finds an unchunked published row anyway (knowledgeIndex.ts chunks it in memory).
  if (stage === 'VERIFIED') await indexDocument(id).catch((err) => console.error('[knowledgeBase/hub] indexing failed:', err instanceof Error ? err.message : err));
}

export async function listHubEntries(category: HubCategory): Promise<HubEntry[]> {
  const rows = await prisma.cdcKnowledgeDocument.findMany({
    where: { sourceFilename: { startsWith: `${ID_PREFIX}${category}/` }, chunkIndex: 0 },
    orderBy: [{ status: 'asc' }, { title: 'asc' }],
    select: { sourceFilename: true, title: true, content: true, status: true, sourceUrl: true, updatedAt: true },
  });
  return rows.map((row) => {
    const parsed = parseHubContent(row.content);
    return {
      id: row.sourceFilename,
      category,
      title: row.title ?? row.sourceFilename,
      url: row.sourceUrl ?? parsed.url,
      description: parsed.description,
      topics: parsed.topics,
      mediaKind: category === 'media' ? parsed.mediaKind ?? 'video' : null,
      stage: stageOf(row.status),
      updatedAt: row.updatedAt,
    };
  });
}

export async function createHubEntry(category: HubCategory, input: HubEntryInput): Promise<string> {
  const clean = validateHubInput(category, input);
  const id = `${ID_PREFIX}${category}/${slugify(clean.title) || 'entry'}-${randomBytes(3).toString('hex')}`;
  await write(id, category, clean, clean.stage ?? 'VERIFIED');
  return id;
}

export async function updateHubEntry(id: string, input: HubEntryInput): Promise<void> {
  const category = categoryOf(id);
  const head = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: id }, select: { status: true } });
  if (!head) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
  const clean = validateHubInput(category, input);
  await write(id, category, clean, clean.stage ?? stageOf(head.status));
}

export async function setHubEntryStage(id: string, stage: KnowledgeStage): Promise<void> {
  categoryOf(id);
  const head = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: id }, select: { status: true, sourceUrl: true } });
  if (!head) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
  if (stage === 'TRASH') {
    if (head.status !== 'ARCHIVED') await trashDocument(id, TRASH_REASON.ADMIN);
    return;
  }
  assertHubUrlAllowed(id, head.sourceUrl); // a third-party video / photo stays in the trash
  await prisma.cdcKnowledgeDocument.updateMany({
    where: { sourceFilename: id },
    data: { status: statusOfStage(stage), ...(head.status === 'ARCHIVED' ? { trashedReason: null, trashedAt: null, supersededById: null } : {}), ...(stage === 'VERIFIED' && head.status !== 'PUBLISHED' ? { reviewedAt: new Date() } : {}) },
  });
  clearKnowledgeIndex();
  if (stage === 'VERIFIED') await indexDocument(id).catch((err) => console.error('[knowledgeBase/hub] indexing failed:', err instanceof Error ? err.message : err));
}

/**
 * Moves an entry to another category (its "folder": aia-tools / aia-links / aia-media) and returns its new id. The id names the
 * category, so this writes the entry under a new id (same fields, same stage, the new category's template) and then removes the
 * old rows - a rename done by an admin, not a deletion of knowledge.
 */
/**
 * Moves to the trash every active hub entry the media policy forbids (a media entry that is not CDC's own, a link to a video
 * platform), with the reason "მესამე მხარის ვიდეო ან ფოტო საიტზე არ ქვეყნდება". The migration could only catch the obvious ones in
 * SQL; the platform's own CDN / storage hosts come from the environment, so the exact rule runs here: at server start and at every
 * freshness run. Idempotent; returns the names trashed.
 */
export async function trashDisallowedHubEntries(): Promise<string[]> {
  const entries = await prisma.cdcKnowledgeDocument.findMany({
    where: { sourceFilename: { startsWith: ID_PREFIX }, chunkIndex: 0, status: { not: 'ARCHIVED' }, sourceUrl: { not: null } },
    select: { sourceFilename: true, sourceUrl: true },
  });
  const trashed: string[] = [];
  for (const entry of entries) {
    try {
      assertHubUrlAllowed(entry.sourceFilename, entry.sourceUrl);
    } catch (err) {
      if (!(err instanceof KnowledgeLibraryError)) throw err;
      await trashDocument(entry.sourceFilename, TRASH_REASON.THIRD_PARTY_MEDIA);
      trashed.push(entry.sourceFilename);
    }
  }
  return trashed;
}

export async function moveHubEntry(id: string, category: HubCategory): Promise<string> {
  const from = categoryOf(id);
  if (from === category) return id;
  const entry = (await listHubEntries(from)).find((e) => e.id === id);
  if (!entry) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
  const clean = validateHubInput(category, { title: entry.title, url: entry.url, description: entry.description, topics: entry.topics, mediaKind: entry.mediaKind ?? undefined });
  const newId = `${ID_PREFIX}${category}/${id.slice(id.lastIndexOf('/') + 1)}`;
  if (await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: newId }, select: { id: true } })) throw new KnowledgeLibraryError('EXISTS', 'An entry with that name already exists in the target category.', 409);
  await write(newId, category, clean, entry.stage);
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: id } });
  clearKnowledgeIndex();
  return newId;
}

export async function deleteHubEntry(id: string): Promise<void> {
  categoryOf(id);
  await purgeDocument(id); // only from the trash (409 NOT_IN_TRASH otherwise)
}
