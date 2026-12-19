/**
 * Knowledge base - writing a NEW VERSION of a document instead of overwriting it, and skipping text that is already there.
 * Exports: VersionedDocument, VersionOutcome, writeVersionedDocument.
 *
 * One call, under a Postgres advisory lock on the canonicalKey (two parallel re-ingestions of the same source cannot both become
 * "version 2"):
 *  1. DUPLICATE - an active (not trashed) document already has exactly this text (contentHash): nothing is written, no second set of
 *     vectors is made. The caller gets the existing document's name.
 *  2. Otherwise the text is written as version max(earlier versions of the key) + 1. It keeps the stable name (`sourceFilename`); an
 *     older version that held that name is renamed to "<name>~v<n>" first, so links to the name always reach the newest version.
 *  3. Older ACTIVE versions of the key go to the trash as "ჩანაცვლდა განახლებული ვერსიით" with supersededById = the new version, and
 *     lose their vectors at once (lifecycle.trashDocument) - unless the older one is VERIFIED and the new one only PENDING: then the
 *     verified one keeps serving until a human verifies the new one (documents.updateDocument -> lifecycle.retireOlderVersions), so
 *     Aia never loses an answer to a draft. A PENDING older version is replaced at once.
 *  4. After the commit: the index cache is cleared, and a VERIFIED + PUBLIC new version is chunked and embedded (best effort: a failed
 *     embedding leaves keyword search working; "Reindex" finishes it).
 * Callers: the admin upload (routes/admin/adminKnowledge.ts), bulk import, distillation and discovery (knowledgeCurator), and the
 * freshness check when a source changed.
 */
import type { KnowledgeDocStatus, KnowledgeVisibility, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { TRASH_REASON, contentHashOf, versionedName } from './canonical';
import { NewDocument, cleanChunks, documentRowsData } from './documents';
import { indexDocument } from './embeddingIndex';
import { DEFAULT_FOLDER_SLUG, folderIdBySlug } from './folders';
import { clearKnowledgeIndex } from './knowledgeIndex';
import { lockCanonicalKey, trashDocument } from './lifecycle';

export interface VersionedDocument extends Omit<NewDocument, 'version'> {
  canonicalKey: string;
}

export interface VersionOutcome {
  outcome: 'CREATED' | 'NEW_VERSION' | 'DUPLICATE';
  /** The document now holding the text (for DUPLICATE: the one that already had it). */
  sourceFilename: string;
  version: number;
  /** Status and visibility of the document named above (for DUPLICATE: the existing one's, which this call did not change). */
  status: KnowledgeDocStatus;
  visibility: KnowledgeVisibility;
  /** Older versions moved to the trash now. */
  trashed: string[];
  /** Older VERIFIED versions that keep serving until the new (PENDING) one is verified. */
  waiting: string[];
  indexing: { chunks: number; embedding: 'done' | 'pending' | 'unavailable' } | null;
}

async function freeName(tx: Prisma.TransactionClient, base: string, version: number): Promise<string> {
  for (let n = 0; n < 20; n++) {
    const candidate = n === 0 ? versionedName(base, version) : `${versionedName(base, version)}-${n + 1}`;
    if (!(await tx.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: candidate }, select: { id: true } }))) return candidate;
  }
  return `${versionedName(base, version)}-${Date.now().toString(36)}`;
}

export async function writeVersionedDocument(doc: VersionedDocument, options: { index?: boolean } = {}): Promise<VersionOutcome> {
  const chunks = cleanChunks(doc.chunks);
  const contentHash = contentHashOf(chunks);
  const folderId = doc.folderId === undefined ? await folderIdBySlug(DEFAULT_FOLDER_SLUG) : doc.folderId;

  const result = await prisma.$transaction(
    async (tx) => {
      await lockCanonicalKey(tx, doc.canonicalKey);

      const duplicate = await tx.cdcKnowledgeDocument.findFirst({ where: { contentHash, status: { not: 'ARCHIVED' } }, orderBy: { chunkIndex: 'asc' }, select: { sourceFilename: true, version: true, status: true, visibility: true } });
      if (duplicate) return { outcome: 'DUPLICATE' as const, ...duplicate, trashed: [], waiting: [] };

      // Earlier versions: the same identity, or whatever holds the name now (an upload with the same file name was always its re-sync).
      const heads = await tx.cdcKnowledgeDocument.findMany({
        where: { chunkIndex: 0, OR: [{ canonicalKey: doc.canonicalKey }, { sourceFilename: doc.sourceFilename }] },
        select: { id: true, sourceFilename: true, status: true, version: true },
      });
      const version = heads.reduce((max, head) => Math.max(max, head.version), 0) + 1;

      // The stable name goes to the new version: whoever holds it now moves to "<name>~v<n>" (ids stay, so do its vectors).
      const holder = heads.find((head) => head.sourceFilename === doc.sourceFilename);
      if (holder) {
        const renamed = await freeName(tx, doc.sourceFilename, holder.version);
        await tx.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: holder.sourceFilename }, data: { sourceFilename: renamed } });
        holder.sourceFilename = renamed;
      }

      await tx.cdcKnowledgeDocument.createMany({ data: documentRowsData({ ...doc, version, chunks }, chunks, folderId ?? null) });
      const newHead = await tx.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: doc.sourceFilename, chunkIndex: 0 }, select: { id: true } });

      const trashed: string[] = [];
      const waiting: string[] = [];
      const now = new Date();
      for (const head of heads) {
        if (head.status === 'ARCHIVED') continue;
        if (head.status === 'PUBLISHED' && doc.status !== 'PUBLISHED') {
          waiting.push(head.sourceFilename);
          continue;
        }
        await trashDocument(head.sourceFilename, TRASH_REASON.SUPERSEDED, { supersededById: newHead.id, db: tx, now });
        trashed.push(head.sourceFilename);
      }
      return { outcome: heads.length > 0 ? ('NEW_VERSION' as const) : ('CREATED' as const), sourceFilename: doc.sourceFilename, version, status: doc.status ?? 'PUBLISHED', visibility: doc.visibility ?? 'PUBLIC', trashed, waiting };
    },
    { timeout: 20_000 }
  );
  clearKnowledgeIndex();

  let indexing: VersionOutcome['indexing'] = null;
  if (result.outcome !== 'DUPLICATE' && doc.status === 'PUBLISHED' && doc.visibility === 'PUBLIC' && options.index !== false) {
    indexing = await indexDocument(result.sourceFilename).catch((err) => {
      console.error('[knowledgeBase/versioning] indexing failed, keyword search still finds it:', err instanceof Error ? err.message : err);
      return { chunks: 0, embedding: 'unavailable' as const };
    });
  }
  return { ...result, indexing };
}
