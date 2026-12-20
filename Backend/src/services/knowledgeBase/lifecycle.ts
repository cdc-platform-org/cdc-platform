/**
 * Knowledge base - the validation lifecycle of every RAG document and who may move it.
 * Exports: KNOWLEDGE_STAGE, KnowledgeStage, stageOf, statusOfStage, isAgentAutonomyOn, lockCanonicalKey, trashDocument,
 *          retireOlderVersions, purgeDocument.
 *
 * The admin panel speaks of three stages; they are the existing KnowledgeDocStatus values (no new column):
 *   VERIFIED = PUBLISHED   Aia uses it (courses, lessons, mentor, homepage assistant when PUBLIC)
 *   PENDING  = DRAFT       waiting for a check, Aia does not see it
 *   TRASH    = ARCHIVED    outdated or unusable, Aia does not see it; can be restored
 * Rights:
 *   - an admin (a human, through the admin API) may do everything, and is the ONLY one who can delete for good,
 *     and only from the trash (purgeDocument refuses anything that is not in TRASH);
 *   - the curator agent may add new knowledge: an entry whose every page is a registry seed on one of the eight official
 *     web-development sites (sourceRegistry.AUTO_VERIFY_HOSTS: MDN, react.dev, nextjs.org, typescriptlang.org, nodejs.org,
 *     tailwindcss.com, web.dev, postgresql.org), each answering 200 just now, goes straight to VERIFIED when the caller opts in
 *     (input.autoVerify); anything else - any other host, a search result, photo / video - is PENDING for a human to check
 *     (curatorAgent.ts). It no longer moves anything to TRASH on its own (owner rule 2026-12-20): broken, outdated and
 *     duplicate material is queued as a problem (knowledgeCurator/hygiene.ts -> issues.ts) and an admin trashes or ignores it.
 *     The extra rights (auto-verify, new versions of changed sources) are on by default (the owner's rule, 2026-12-08) and
 *     switched off with KNOWLEDGE_AGENT_AUTONOMY=false (then the agent only adds PENDING drafts). It never deletes:
 *     knowledgeCurator imports nothing that removes rows (checked by knowledgeBase/__tests__/lifecycle.test.ts).
 * Moving to the trash (trashDocument) always records WHY (canonical.TRASH_REASON, shown in the "ურნა" tab) and when, and drops the
 * document's retrieval chunks + vectors at once: nothing in the trash can be found by search, even before the index cache expires.
 * Restoring re-chunks it (documents.updateDocument).
 */
import type { KnowledgeDocStatus, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { TRASH_REASON } from './canonical';
import { KnowledgeLibraryError } from './errors';
import { clearKnowledgeIndex } from './knowledgeIndex';

export const KNOWLEDGE_STAGE = ['VERIFIED', 'PENDING', 'TRASH'] as const;
export type KnowledgeStage = (typeof KNOWLEDGE_STAGE)[number];

const STATUS_OF: Record<KnowledgeStage, KnowledgeDocStatus> = { VERIFIED: 'PUBLISHED', PENDING: 'DRAFT', TRASH: 'ARCHIVED' };

export const statusOfStage = (stage: KnowledgeStage): KnowledgeDocStatus => STATUS_OF[stage];
export const stageOf = (status: KnowledgeDocStatus): KnowledgeStage => (status === 'PUBLISHED' ? 'VERIFIED' : status === 'DRAFT' ? 'PENDING' : 'TRASH');

/** The agent's extra rights (verify registry-only entries, write new versions of changed sources). On unless KNOWLEDGE_AGENT_AUTONOMY=false. */
export const isAgentAutonomyOn = () => process.env.KNOWLEDGE_AGENT_AUTONOMY?.trim().toLowerCase() !== 'false';

const LOCK_PREFIX = 'knowledge-key:';

/** Serialises every change of one canonicalKey's versions (a new version in versioning.ts, a verify / restore in documents.ts). */
export async function lockCanonicalKey(tx: Prisma.TransactionClient, canonicalKey: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK_PREFIX + canonicalKey}))`;
}

/**
 * Moves every row of a document to the trash with the reason, and deletes its retrieval chunks (vectors). Inside a transaction pass
 * `db` (the caller clears the index after the commit). Returns the number of rows moved (0 = no such document).
 */
export async function trashDocument(sourceFilename: string, reason: string, options: { supersededById?: string | null; db?: Prisma.TransactionClient; now?: Date } = {}): Promise<number> {
  const db = options.db ?? prisma;
  const rows = await db.cdcKnowledgeDocument.findMany({ where: { sourceFilename }, select: { id: true } });
  if (rows.length === 0) return 0;
  await db.cdcKnowledgeDocument.updateMany({
    where: { sourceFilename },
    data: { status: 'ARCHIVED', trashedReason: reason.slice(0, 300), trashedAt: options.now ?? new Date(), ...(options.supersededById !== undefined ? { supersededById: options.supersededById } : {}) },
  });
  await db.cdcKnowledgeChunk.deleteMany({ where: { documentId: { in: rows.map((row) => row.id) } } });
  if (!options.db) clearKnowledgeIndex();
  return rows.length;
}

/**
 * After a document became VERIFIED, it is the ONE verified version of its canonicalKey:
 *  - every OLDER version that is still active (VERIFIED or PENDING) goes to the trash as "superseded", pointing at this one. A new
 *    version that arrives PENDING leaves a VERIFIED older one serving until a human verifies the new one (versioning.ts) - this is
 *    that moment;
 *  - a NEWER version that is VERIFIED goes to the trash too, as "replaced by the restored version": an admin restored an older
 *    version from the trash, and Aia must never serve two contradicting versions. A newer PENDING draft is left waiting.
 * Returns the file names it trashed.
 */
export async function retireOlderVersions(headId: string, options: { db?: Prisma.TransactionClient } = {}): Promise<string[]> {
  const db = options.db ?? prisma;
  // By id, not by name: a re-ingestion may have renamed this version (to "<name>~v<n>") since the caller read it.
  const head = await db.cdcKnowledgeDocument.findUnique({ where: { id: headId }, select: { id: true, sourceFilename: true, canonicalKey: true, version: true, status: true } });
  if (!head?.canonicalKey || head.status !== 'PUBLISHED') return [];
  const others = await db.cdcKnowledgeDocument.findMany({
    where: {
      canonicalKey: head.canonicalKey,
      sourceFilename: { not: head.sourceFilename },
      OR: [{ version: { lt: head.version }, status: { not: 'ARCHIVED' } }, { version: { gt: head.version }, status: 'PUBLISHED' }],
    },
    select: { sourceFilename: true, version: true },
    distinct: ['sourceFilename'],
  });
  for (const other of others) await trashDocument(other.sourceFilename, other.version < head.version ? TRASH_REASON.SUPERSEDED : TRASH_REASON.RESTORED_OLDER, { supersededById: head.id, db });
  if (!options.db) clearKnowledgeIndex();
  return others.map((row) => row.sourceFilename);
}

/** Deletes a document for good - admin only, and only from the trash. Returns the number of rows removed. */
export async function purgeDocument(sourceFilename: string): Promise<number> {
  const rows = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename }, select: { status: true } });
  if (rows.length === 0) throw new KnowledgeLibraryError('NOT_FOUND', 'No document with that name.', 404);
  if (rows.some((row) => row.status !== 'ARCHIVED')) throw new KnowledgeLibraryError('NOT_IN_TRASH', 'Move the document to the trash first; only a document in the trash can be deleted for good.', 409);
  const { count } = await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename, status: 'ARCHIVED' } }); // chunk rows cascade
  clearKnowledgeIndex();
  return count;
}
