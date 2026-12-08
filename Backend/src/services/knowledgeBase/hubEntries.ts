/**
 * Knowledge base - Aia's knowledge hub entries: platform TOOLS (workspaces), LINKS and MEDIA (videos, photos).
 * Exports: HUB_CATEGORIES, HubCategory, HubEntry, HubEntryInput, validateHubInput, listHubEntries, createHubEntry, updateHubEntry,
 *          setHubEntryEnabled, deleteHubEntry, renderHubContent, parseHubContent.
 *
 * No new table: an entry is ONE row of cdc_knowledge_documents in a reserved folder (aia-tools / aia-links / aia-media,
 * created by the migration 20261208120000_aia_knowledge_hub and re-created here if missing). Its text is a fixed,
 * labelled template (renderHubContent) so the SAME row is what Aia retrieves (hybrid search over published + public
 * chunks: courses, lessons, mentor) and what the admin form edits (parseHubContent reads the fields back).
 * Enabled = PUBLISHED, disabled = ARCHIVED (an archived row never reaches the index). Always PUBLIC: hub entries are
 * introductory material about the platform, never paid content.
 * Documents ("knowledge sources") stay in the normal library (documents.ts); the admin hub page shows both.
 * Callers: routes/admin/adminAiaHub.ts.
 */
import { randomBytes } from 'crypto';
import type { KnowledgeResourceType } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { createDocumentRows, deleteDocument } from './documents';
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
  enabled?: boolean;
}

export interface HubEntry extends Required<Omit<HubEntryInput, 'mediaKind'>> {
  id: string;
  category: HubCategory;
  mediaKind: MediaKind | null;
  enabled: boolean;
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
  // A site path (one leading slash, never "//host") or https: the address is shown to learners, so no javascript:, data: or http.
  if (url.length > MAX.url || !(/^\/(?!\/)[^\s]*$/.test(url) || /^https:\/\/[^\s/]+[^\s]*$/i.test(url))) throw new KnowledgeLibraryError('URL', 'The address must be a site path (/...) or an https:// link.');
  if (!description || description.length > MAX.description) throw new KnowledgeLibraryError('DESCRIPTION', `A description of 1-${MAX.description} characters is required.`);
  if (topics.length > MAX.topics) throw new KnowledgeLibraryError('TOPICS', `Topics are at most ${MAX.topics} characters.`);
  const mediaKind = category === 'media' ? (input.mediaKind === 'image' ? 'image' : 'video') : undefined;
  return { title, url, description, topics, mediaKind, enabled: input.enabled };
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

async function write(id: string, category: HubCategory, input: HubEntryInput, enabled: boolean): Promise<void> {
  await createDocumentRows({
    sourceFilename: id,
    chunks: [renderHubContent(category, input)],
    folderId: await folderId(category),
    status: enabled ? 'PUBLISHED' : 'ARCHIVED',
    visibility: 'PUBLIC',
    resourceType: FOLDERS[category].type,
    createdBy: 'ADMIN',
    title: input.title,
    sourceUrl: input.url,
  });
  // Best effort: keyword search finds an unchunked published row anyway (knowledgeIndex.ts chunks it in memory).
  if (enabled) await indexDocument(id).catch((err) => console.error('[knowledgeBase/hub] indexing failed:', err instanceof Error ? err.message : err));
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
      enabled: row.status === 'PUBLISHED',
      updatedAt: row.updatedAt,
    };
  });
}

export async function createHubEntry(category: HubCategory, input: HubEntryInput): Promise<string> {
  const clean = validateHubInput(category, input);
  const id = `${ID_PREFIX}${category}/${slugify(clean.title) || 'entry'}-${randomBytes(3).toString('hex')}`;
  await write(id, category, clean, clean.enabled ?? true);
  return id;
}

export async function updateHubEntry(id: string, input: HubEntryInput): Promise<void> {
  const category = categoryOf(id);
  const head = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: id }, select: { status: true } });
  if (!head) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
  const clean = validateHubInput(category, input);
  await write(id, category, clean, clean.enabled ?? head.status === 'PUBLISHED');
}

export async function setHubEntryEnabled(id: string, enabled: boolean): Promise<void> {
  categoryOf(id);
  const { count } = await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: id }, data: { status: enabled ? 'PUBLISHED' : 'ARCHIVED' } });
  if (count === 0) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
  clearKnowledgeIndex();
  if (enabled) await indexDocument(id).catch((err) => console.error('[knowledgeBase/hub] indexing failed:', err instanceof Error ? err.message : err));
}

export async function deleteHubEntry(id: string): Promise<void> {
  categoryOf(id);
  if ((await deleteDocument(id)) === 0) throw new KnowledgeLibraryError('NOT_FOUND', 'No such hub entry.', 404);
}
