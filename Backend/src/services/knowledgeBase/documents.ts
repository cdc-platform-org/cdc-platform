/**
 * Knowledge base - documents of the library: list, create, edit, publish, delete (admin side).
 * Exports: DocumentView, DocumentFilter, DocumentPatch, NewDocument, LinkState, listDocuments, createDocumentRows,
 *          updateDocument, deleteDocument, MAX_EDITABLE_CHARS.
 *
 * A "document" is all rows of one sourceFilename; folder, status, visibility, resource type and the source fields are
 * the same on every row, so every change here is one updateMany. The rules that keep the public side safe:
 *  - only status PUBLISHED + visibility PUBLIC ever leaves the admin panel (knowledgeIndex.ts, the public GET);
 *  - a document the curator agent made (createdBy CURATOR_AGENT) is published only after its links were verified, and
 *    never while a later check found one broken;
 *  - a link an admin types (sourceUrl, officialInstallUrl) is verified live (https, official host, SSRF-safe, 2xx)
 *    before it is saved, and a toolKey must be one of Aia's known tools;
 *  - publishing or editing a public document re-chunks it and fills in its embeddings (embeddingIndex.ts) and clears
 *    the search index at once, so Aia and the chat see the change immediately.
 * Text can be edited by hand only for a single-row document (the curator's notes and short entries); a multi-row upload
 * is re-uploaded instead.
 * Versions (canonical.ts, versioning.ts): every write records the document's identity (canonicalKey, default "file:<name>"), the
 * fingerprint of its text (contentHash) and its version. Moving to the trash records why and drops the vectors; leaving the trash
 * clears that; verifying a document retires its older versions (lifecycle.retireOlderVersions). The admin view shows all of it,
 * including which version replaced a trashed one. sourceUrl (the origin) is admin-only: nothing here is served to learners.
 */
import { KnowledgeCreator, KnowledgeDocStatus, KnowledgeResourceType, KnowledgeVisibility, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { TOOL_KEYS } from '../aiaDemo/canvas';
import { isOfficialUrlForTool } from '../knowledgeCurator/sourceRegistry';
import { domainOf } from '../knowledgeCurator/urlGuard';
import { LinkValidator, validateOfficialLink } from '../knowledgeCurator/linkValidator';
import { TRASH_REASON, contentHashOf } from './canonical';
import { indexDocument } from './embeddingIndex';
import { KnowledgeLibraryError } from './errors';
import { DEFAULT_FOLDER_SLUG, folderIdBySlug } from './folders';
import { clearKnowledgeIndex } from './knowledgeIndex';
import { lockCanonicalKey, retireOlderVersions } from './lifecycle';
import { assertHubUrlAllowed } from './mediaPolicy';

export const MAX_EDITABLE_CHARS = 6000;
const LIST_LIMIT = 300;
const ROW_SCAN_LIMIT = 4000;

export type LinkState = 'none' | 'unverified' | 'verified' | 'broken';

export interface DocumentView {
  sourceFilename: string;
  title: string;
  folderId: string | null;
  folderSlug: string | null;
  folderNameKa: string | null;
  status: KnowledgeDocStatus;
  visibility: KnowledgeVisibility;
  resourceType: KnowledgeResourceType;
  sourceUrl: string | null;
  sourceDomain: string | null;
  officialInstallUrl: string | null;
  toolKey: string | null;
  verifiedAt: Date | null;
  freshnessCheckedAt: Date | null;
  linkState: LinkState;
  createdBy: KnowledgeCreator;
  sourceGapId: string | null;
  rows: number;
  totalChars: number;
  preview: string;
  /** The full text, only for a single-part document within MAX_EDITABLE_CHARS - exactly the documents that can be edited by hand. */
  content: string | null;
  editable: boolean;
  chunks: { total: number; embedded: number };
  updatedAt: Date;
  canonicalKey: string | null;
  version: number;
  /** The new version that replaced this one (trash only), or null. */
  supersededBy: { sourceFilename: string; title: string; version: number } | null;
  trashedReason: string | null;
  trashedAt: Date | null;
  /** Last freshness check of the source (= freshnessCheckedAt). */
  lastCheckedAt: Date | null;
  reviewedAt: Date | null;
}

export interface DocumentFilter {
  folderId?: string;
  status?: KnowledgeDocStatus;
  visibility?: KnowledgeVisibility;
  resourceType?: KnowledgeResourceType;
  q?: string;
}

export interface DocumentPatch {
  status?: KnowledgeDocStatus;
  visibility?: KnowledgeVisibility;
  folderId?: string;
  title?: string | null;
  resourceType?: KnowledgeResourceType;
  toolKey?: string | null;
  sourceUrl?: string | null;
  officialInstallUrl?: string | null;
  content?: string;
}

export interface NewDocument {
  sourceFilename: string;
  chunks: string[];
  folderId?: string | null;
  status: KnowledgeDocStatus;
  visibility: KnowledgeVisibility;
  resourceType: KnowledgeResourceType;
  createdBy: KnowledgeCreator;
  title?: string | null;
  toolKey?: string | null;
  sourceUrl?: string | null;
  officialInstallUrl?: string | null;
  sourceDomain?: string | null;
  verifiedAt?: Date | null;
  freshnessCheckedAt?: Date | null;
  sourceGapId?: string | null;
  originDocumentId?: string | null;
  originConsentId?: string | null;
  /** Identity across versions (canonical.canonicalKeyFor); default "file:<sourceFilename>". */
  canonicalKey?: string | null;
  version?: number;
  /** sha256 of the source page the text was made from (freshness compares it). */
  originContentHash?: string | null;
  /** Default: now for a VERIFIED document, else null. */
  reviewedAt?: Date | null;
}

/** The rows of one document (every row carries the same metadata; contentHash covers ALL rows). Used here and by versioning.ts. */
export function documentRowsData(doc: NewDocument, chunks: string[], folderId: string | null): Prisma.CdcKnowledgeDocumentCreateManyInput[] {
  const contentHash = contentHashOf(chunks);
  const reviewedAt = doc.reviewedAt !== undefined ? doc.reviewedAt : doc.status === 'PUBLISHED' ? new Date() : null;
  return chunks.map((content, chunkIndex) => ({
    sourceFilename: doc.sourceFilename,
    chunkIndex,
    totalChunks: chunks.length,
    content,
    folderId,
    status: doc.status,
    visibility: doc.visibility,
    resourceType: doc.resourceType,
    createdBy: doc.createdBy,
    title: doc.title ?? null,
    toolKey: doc.toolKey ?? null,
    sourceUrl: doc.sourceUrl ?? null,
    officialInstallUrl: doc.officialInstallUrl ?? null,
    sourceDomain: doc.sourceDomain ?? null,
    verifiedAt: doc.verifiedAt ?? null,
    freshnessCheckedAt: doc.freshnessCheckedAt ?? null,
    sourceGapId: doc.sourceGapId ?? null,
    originDocumentId: doc.originDocumentId ?? null,
    originConsentId: doc.originConsentId ?? null,
    canonicalKey: doc.canonicalKey ?? `file:${doc.sourceFilename}`,
    contentHash,
    version: doc.version ?? 1,
    originContentHash: doc.originContentHash ?? null,
    reviewedAt,
  }));
}

/** Trimmed, non-empty parts; throws EMPTY when nothing is left. */
export function cleanChunks(chunks: readonly string[]): string[] {
  const clean = chunks.map((chunk) => chunk.trim()).filter(Boolean);
  if (clean.length === 0) throw new KnowledgeLibraryError('EMPTY', 'The document has no text.');
  return clean;
}

export function linkStateOf(doc: { sourceUrl: string | null; officialInstallUrl: string | null; verifiedAt: Date | null; freshnessCheckedAt: Date | null }): LinkState {
  if (!doc.sourceUrl && !doc.officialInstallUrl) return 'none';
  if (!doc.verifiedAt) return 'unverified';
  return doc.freshnessCheckedAt && doc.freshnessCheckedAt > doc.verifiedAt ? 'broken' : 'verified';
}

// The folder and everything below it (a folder shows the documents of its subfolders too).
async function folderWithDescendants(folderId: string): Promise<{ ids: string[]; includeUnfiled: boolean }> {
  const folders = await prisma.knowledgeFolder.findMany({ select: { id: true, parentId: true, slug: true } });
  const ids = new Set([folderId]);
  for (let pass = 0; pass < 10; pass++) for (const folder of folders) if (folder.parentId && ids.has(folder.parentId)) ids.add(folder.id);
  const fallback = folders.find((folder) => folder.slug === DEFAULT_FOLDER_SLUG)?.id;
  return { ids: [...ids], includeUnfiled: fallback === folderId };
}

export async function listDocuments(filter: DocumentFilter = {}): Promise<DocumentView[]> {
  const where: Prisma.CdcKnowledgeDocumentWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.visibility) where.visibility = filter.visibility;
  if (filter.resourceType) where.resourceType = filter.resourceType;
  if (filter.folderId) {
    const { ids, includeUnfiled } = await folderWithDescendants(filter.folderId);
    where.OR = [{ folderId: { in: ids } }, ...(includeUnfiled ? [{ folderId: null }] : [])];
  }
  const q = filter.q?.trim().slice(0, 100);
  if (q) {
    // The text filter picks DOCUMENTS (file names), then every part of those documents is loaded: matching rows directly would show a
    // 3-part upload as a 1-part document made of whichever part contains the word (wrong size, preview, and an "editable" flag that 422s).
    const matching = await prisma.cdcKnowledgeDocument.findMany({
      where: { ...where, AND: [{ OR: [{ sourceFilename: { contains: q, mode: 'insensitive' } }, { title: { contains: q, mode: 'insensitive' } }, { content: { contains: q, mode: 'insensitive' } }, { sourceDomain: { contains: q, mode: 'insensitive' } }] }] },
      select: { sourceFilename: true },
      distinct: ['sourceFilename'],
      take: LIST_LIMIT,
    });
    where.sourceFilename = { in: matching.map((row) => row.sourceFilename) };
  }
  const rows = await prisma.cdcKnowledgeDocument.findMany({
    where,
    include: { folder: { select: { slug: true, nameKa: true } } },
    orderBy: [{ updatedAt: 'desc' }, { sourceFilename: 'asc' }, { chunkIndex: 'asc' }],
    take: ROW_SCAN_LIMIT,
  });
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) grouped.set(row.sourceFilename, [...(grouped.get(row.sourceFilename) ?? []), row]);
  const files = [...grouped.entries()].slice(0, LIST_LIMIT);

  const ids = files.flatMap(([, list]) => list.map((row) => row.id));
  const [allChunks, embeddedChunks] = await Promise.all([
    prisma.cdcKnowledgeChunk.groupBy({ by: ['documentId'], where: { documentId: { in: ids } }, _count: { _all: true } }),
    prisma.cdcKnowledgeChunk.groupBy({ by: ['documentId'], where: { documentId: { in: ids }, embedding: { isEmpty: false } }, _count: { _all: true } }),
  ]);
  const totalOf = new Map(allChunks.map((item) => [item.documentId, item._count._all]));
  const embeddedOf = new Map(embeddedChunks.map((item) => [item.documentId, item._count._all]));
  // "Replaced by": supersededById is the id of the new version's first row (ids survive the rename of a later version).
  const successorIds = [...new Set(files.map(([, list]) => list[0].supersededById).filter((id): id is string => !!id))];
  const successors = successorIds.length ? await prisma.cdcKnowledgeDocument.findMany({ where: { id: { in: successorIds } }, select: { id: true, sourceFilename: true, title: true, version: true } }) : [];
  const successorOf = new Map(successors.map((row) => [row.id, { sourceFilename: row.sourceFilename, title: row.title ?? row.sourceFilename, version: row.version }]));

  return files.map(([sourceFilename, list]) => {
    const sorted = [...list].sort((a, b) => a.chunkIndex - b.chunkIndex);
    const head = sorted[0];
    return {
      sourceFilename,
      title: head.title ?? sourceFilename,
      folderId: head.folderId,
      folderSlug: head.folder?.slug ?? null,
      folderNameKa: head.folder?.nameKa ?? null,
      status: head.status,
      visibility: head.visibility,
      resourceType: head.resourceType,
      sourceUrl: head.sourceUrl,
      sourceDomain: head.sourceDomain,
      officialInstallUrl: head.officialInstallUrl,
      toolKey: head.toolKey,
      verifiedAt: head.verifiedAt,
      freshnessCheckedAt: head.freshnessCheckedAt,
      linkState: linkStateOf(head),
      createdBy: head.createdBy,
      sourceGapId: head.sourceGapId,
      rows: sorted.length,
      totalChars: sorted.reduce((sum, row) => sum + row.content.length, 0),
      preview: head.content.slice(0, 400),
      content: sorted.length === 1 && head.content.length <= MAX_EDITABLE_CHARS ? head.content : null,
      editable: sorted.length === 1 && head.content.length <= MAX_EDITABLE_CHARS,
      chunks: { total: sorted.reduce((sum, row) => sum + (totalOf.get(row.id) ?? 0), 0), embedded: sorted.reduce((sum, row) => sum + (embeddedOf.get(row.id) ?? 0), 0) },
      updatedAt: sorted.reduce((latest, row) => (row.updatedAt > latest ? row.updatedAt : latest), head.updatedAt),
      canonicalKey: head.canonicalKey,
      version: head.version,
      supersededBy: head.supersededById ? successorOf.get(head.supersededById) ?? null : null,
      trashedReason: head.trashedReason,
      trashedAt: head.trashedAt,
      lastCheckedAt: head.freshnessCheckedAt,
      reviewedAt: head.reviewedAt,
    };
  });
}

/**
 * Writes (or re-syncs, replacing the rows of the same file name) one document. Returns the number of rows. This is the
 * in-place write; a write that should keep the older text as a version in the trash goes through versioning.writeVersionedDocument.
 */
export async function createDocumentRows(doc: NewDocument): Promise<number> {
  const chunks = cleanChunks(doc.chunks);
  const folderId = doc.folderId === undefined ? await folderIdBySlug(DEFAULT_FOLDER_SLUG) : doc.folderId;
  await prisma.$transaction([
    prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: doc.sourceFilename } }),
    prisma.cdcKnowledgeDocument.createMany({ data: documentRowsData(doc, chunks, folderId) }),
  ]);
  clearKnowledgeIndex();
  return chunks.length;
}

export async function deleteDocument(sourceFilename: string): Promise<number> {
  const { count } = await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename } }); // chunk rows cascade
  clearKnowledgeIndex();
  return count;
}

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

/** Applies an admin's change to one document. Throws KnowledgeLibraryError (404 / 422) with the reason. */
export async function updateDocument(
  sourceFilename: string,
  patch: DocumentPatch,
  deps: { validateLink?: LinkValidator } = {}
): Promise<{ sourceFilename: string; status: KnowledgeDocStatus; visibility: KnowledgeVisibility; indexing: { chunks: number; embedding: 'done' | 'pending' | 'unavailable' } | null }> {
  const validateLink = deps.validateLink ?? ((url: string) => validateOfficialLink(url));
  const rows = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename }, orderBy: { chunkIndex: 'asc' } });
  if (rows.length === 0) throw new KnowledgeLibraryError('NOT_FOUND', 'No document with that name.', 404);
  const head = rows[0];
  const data: Prisma.CdcKnowledgeDocumentUncheckedUpdateManyInput = {};

  if (patch.folderId !== undefined) {
    // A hub entry (tools / links / media) lives in its reserved folder; it changes "folder" by moving category (hubEntries.moveHubEntry).
    if (sourceFilename.startsWith('aia-hub/')) throw new KnowledgeLibraryError('HUB_ENTRY', 'Move a tool, link or media entry between categories in its own tab.', 409);
    if (!(await prisma.knowledgeFolder.findUnique({ where: { id: patch.folderId }, select: { id: true } }))) throw new KnowledgeLibraryError('FOLDER_NOT_FOUND', 'No such folder.', 404);
    data.folderId = patch.folderId;
  }
  if (patch.title !== undefined) data.title = patch.title ? clip(patch.title, 160) || null : null;
  if (patch.resourceType !== undefined) data.resourceType = patch.resourceType;
  if (patch.visibility !== undefined) data.visibility = patch.visibility;
  if (patch.toolKey !== undefined) {
    if (patch.toolKey !== null && !(TOOL_KEYS as readonly string[]).includes(patch.toolKey)) throw new KnowledgeLibraryError('UNKNOWN_TOOL', `toolKey must be one of: ${TOOL_KEYS.join(', ')}.`);
    data.toolKey = patch.toolKey;
  }

  // A link the admin types is verified live before it is saved. A new source address starts a new "gone twice" count
  // (freshness.ts): the old address's 404 says nothing about the new one.
  if (patch.sourceUrl !== undefined && (patch.sourceUrl?.trim() || null) !== head.sourceUrl) data.lastCheckStatus = null;
  const nextLinks: Record<'sourceUrl' | 'officialInstallUrl', string | null> = { sourceUrl: head.sourceUrl, officialInstallUrl: head.officialInstallUrl };
  let stamp: Date | null = null;
  const checkedFields = new Set<string>();
  for (const field of ['sourceUrl', 'officialInstallUrl'] as const) {
    const value = patch[field];
    if (value === undefined) continue;
    if (value === null || value === '') {
      data[field] = null;
      nextLinks[field] = null;
      continue;
    }
    const check = await validateLink(value.trim());
    if (!check.ok) throw new KnowledgeLibraryError('LINK_REJECTED', `The link was not accepted (${check.reason ?? 'unknown reason'}).`);
    data[field] = value.trim();
    nextLinks[field] = value.trim();
    checkedFields.add(field);
    stamp = check.checkedAt;
    if (field === 'sourceUrl') data.sourceDomain = domainOf(value);
  }
  if (stamp) {
    // verifiedAt / freshnessCheckedAt are ONE stamp for BOTH links, so it may only say "verified" when every link left on the document passed:
    // the link that was not edited is checked now too (otherwise saving one good link would hide that the other one is dead).
    let allOk = true;
    for (const field of ['sourceUrl', 'officialInstallUrl'] as const) {
      const url = nextLinks[field];
      if (!url || checkedFields.has(field)) continue;
      if (!(await validateLink(url)).ok) allOk = false;
    }
    data.freshnessCheckedAt = stamp;
    if (allOk) data.verifiedAt = stamp;
  }
  // An install link must be an official page of THE tool it is attached to (Aia sends a student there), not of any allow-listed vendor.
  const nextTool = patch.toolKey !== undefined ? patch.toolKey : head.toolKey;
  if ((patch.toolKey !== undefined || patch.officialInstallUrl !== undefined) && nextTool && nextLinks.officialInstallUrl && !isOfficialUrlForTool(nextTool, nextLinks.officialInstallUrl)) {
    throw new KnowledgeLibraryError('INSTALL_URL_MISMATCH', `The install link is not an official page of "${nextTool}".`);
  }

  let contentChanged = false;
  if (patch.content !== undefined) {
    if (rows.length !== 1) throw new KnowledgeLibraryError('NOT_EDITABLE', 'Only a single-part document can be edited here; upload the new version instead.');
    const content = patch.content.trim();
    if (!content) throw new KnowledgeLibraryError('EMPTY', 'The text cannot be empty.');
    if (content.length > MAX_EDITABLE_CHARS) throw new KnowledgeLibraryError('TOO_LONG', `The text is longer than ${MAX_EDITABLE_CHARS} characters.`);
    contentChanged = content !== head.content;
  }

  // A copy of a trainer's material (made under their consent) keeps the scope they agreed to: AI answers only, their text as it is.
  if (head.originConsentId && ((patch.visibility !== undefined && patch.visibility !== head.visibility) || contentChanged)) {
    throw new KnowledgeLibraryError('CONSENT_SCOPE', "This is a trainer's material shared under their consent: its visibility and text cannot be changed.", 409);
  }

  const nextStatus = patch.status ?? head.status;
  const nextVisibility = patch.visibility ?? head.visibility;
  if (nextStatus === 'PUBLISHED' && head.createdBy === 'CURATOR_AGENT') {
    const verifiedAt = (data.verifiedAt as Date | undefined) ?? head.verifiedAt;
    const checkedAt = (data.freshnessCheckedAt as Date | undefined) ?? head.freshnessCheckedAt;
    if (!verifiedAt) throw new KnowledgeLibraryError('NOT_VERIFIED', 'The links of this draft were never verified, so it cannot be published.');
    if (checkedAt && checkedAt > verifiedAt) throw new KnowledgeLibraryError('LINK_BROKEN', 'A link of this document answered with an error at the last check; fix or replace it first.');
  }
  // A third-party video / photo hub entry stays in the trash: it may never become visible again (mediaPolicy.ts).
  if (nextStatus !== 'ARCHIVED' && head.status === 'ARCHIVED') assertHubUrlAllowed(sourceFilename, head.sourceUrl);
  const now = new Date();
  if (patch.status !== undefined && patch.status !== head.status) {
    data.status = patch.status;
    if (patch.status === 'ARCHIVED') Object.assign(data, { trashedReason: TRASH_REASON.ADMIN, trashedAt: now });
    else Object.assign(data, { trashedReason: null, trashedAt: null, supersededById: null }); // also when a refresh trashed it meanwhile
    if (patch.status === 'PUBLISHED') data.reviewedAt = now;
  }
  if (contentChanged) data.reviewedAt = now;

  const ids = rows.map((row) => row.id);
  const becameVerified = nextStatus === 'PUBLISHED' && head.status !== 'PUBLISHED';
  await prisma.$transaction(async (tx) => {
    // Under the same lock as a new version (versioning.ts), and by id: a refresh that lands meanwhile renames THESE rows and writes
    // its draft under the name - the admin's verify must still apply to what the admin read, never to the unreviewed draft.
    if (head.canonicalKey && (becameVerified || data.status !== undefined)) await lockCanonicalKey(tx, head.canonicalKey);
    if (Object.keys(data).length > 0) await tx.cdcKnowledgeDocument.updateMany({ where: { id: { in: ids } }, data });
    if (contentChanged && patch.content !== undefined) await tx.cdcKnowledgeDocument.update({ where: { id: head.id }, data: { content: patch.content.trim(), contentHash: contentHashOf([patch.content.trim()]) } });
    // In the trash a document keeps no retrieval chunks: its vectors can never be found (a restore re-chunks it below).
    if (nextStatus === 'ARCHIVED' && head.status !== 'ARCHIVED') await tx.cdcKnowledgeChunk.deleteMany({ where: { documentId: { in: ids } } });
    // Verified now: in the same locked transaction its other versions (same canonicalKey) go to the trash (lifecycle.ts).
    if (becameVerified) await retireOlderVersions(head.id, { db: tx });
  });
  clearKnowledgeIndex();
  // The name may have moved to a newer version meanwhile ("<name>~v<n>" is then this one): index what was really changed.
  sourceFilename = (await prisma.cdcKnowledgeDocument.findUnique({ where: { id: head.id }, select: { sourceFilename: true } }))?.sourceFilename ?? sourceFilename;

  // Public + published documents are searched: re-chunk and embed them after a publish, a text edit or a visibility change - and
  // after a new title or folder, because each chunk is embedded together with its document title and folder path.
  const becamePublic = nextStatus === 'PUBLISHED' && nextVisibility === 'PUBLIC' && (head.status !== 'PUBLISHED' || head.visibility !== 'PUBLIC');
  const titleOrFolderChanged = (data.title !== undefined && data.title !== head.title) || (data.folderId !== undefined && data.folderId !== head.folderId);
  const indexing = nextStatus === 'PUBLISHED' && nextVisibility === 'PUBLIC' && (becamePublic || contentChanged || titleOrFolderChanged) ? await indexDocument(sourceFilename) : null;
  return { sourceFilename, status: nextStatus, visibility: nextVisibility, indexing };
}
