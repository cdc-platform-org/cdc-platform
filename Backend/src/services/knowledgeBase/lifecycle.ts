/**
 * Knowledge base - the validation lifecycle of every RAG document and who may move it.
 * Exports: KNOWLEDGE_STAGE, KnowledgeStage, stageOf, statusOfStage, isAgentAutonomyOn, purgeDocument.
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
 *     (curatorAgent.ts); it moves its OWN entries whose links failed two checks in a row to TRASH (freshness.ts).
 *     Both extra rights (verify, trash) are on by default (the owner's rule, 2026-12-08) and switched off with
 *     KNOWLEDGE_AGENT_AUTONOMY=false (then the agent only adds PENDING drafts). It never deletes: knowledgeCurator imports
 *     nothing that removes rows (checked by knowledgeBase/__tests__/lifecycle.test.ts).
 */
import type { KnowledgeDocStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { KnowledgeLibraryError } from './errors';
import { clearKnowledgeIndex } from './knowledgeIndex';

export const KNOWLEDGE_STAGE = ['VERIFIED', 'PENDING', 'TRASH'] as const;
export type KnowledgeStage = (typeof KNOWLEDGE_STAGE)[number];

const STATUS_OF: Record<KnowledgeStage, KnowledgeDocStatus> = { VERIFIED: 'PUBLISHED', PENDING: 'DRAFT', TRASH: 'ARCHIVED' };

export const statusOfStage = (stage: KnowledgeStage): KnowledgeDocStatus => STATUS_OF[stage];
export const stageOf = (status: KnowledgeDocStatus): KnowledgeStage => (status === 'PUBLISHED' ? 'VERIFIED' : status === 'DRAFT' ? 'PENDING' : 'TRASH');

/** The agent's extra rights (verify registry-only entries, trash its own dead ones). On unless KNOWLEDGE_AGENT_AUTONOMY=false. */
export const isAgentAutonomyOn = () => process.env.KNOWLEDGE_AGENT_AUTONOMY?.trim().toLowerCase() !== 'false';

/** Deletes a document for good - admin only, and only from the trash. Returns the number of rows removed. */
export async function purgeDocument(sourceFilename: string): Promise<number> {
  const rows = await prisma.cdcKnowledgeDocument.findMany({ where: { sourceFilename }, select: { status: true } });
  if (rows.length === 0) throw new KnowledgeLibraryError('NOT_FOUND', 'No document with that name.', 404);
  if (rows.some((row) => row.status !== 'ARCHIVED')) throw new KnowledgeLibraryError('NOT_IN_TRASH', 'Move the document to the trash first; only a document in the trash can be deleted for good.', 409);
  const { count } = await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename, status: 'ARCHIVED' } }); // chunk rows cascade
  clearKnowledgeIndex();
  return count;
}
