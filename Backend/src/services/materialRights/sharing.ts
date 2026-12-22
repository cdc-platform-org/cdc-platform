/**
 * Trainer material - opt-in sharing: the consent record and the SHARED_FOUNDATIONAL copy made under it.
 * Exports: grantSharing, revokeSharing, removeCopy, syncSharedCopy, sharedDocumentIds.
 *
 * The copy is a DRAFT + AI_ONLY knowledge document: an admin reviews it before any other course can use it, and it is
 * never listed to visitors (knowledgeBase keeps visibility PUBLIC for that). Withdrawing deletes the copy at once.
 * material_consents is append-only (who, when, which wording).
 */
import { prisma } from '../../lib/prisma';
import { createDocumentRows } from '../knowledgeBase/documents';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
import { logAdminAction } from '../account/auditLogService';
import { MATERIAL_TERMS_VERSION, SHARE_PURPOSE, wordingHash, type ConsentLocale } from './terms';

const MAX_SHARED_CHARS = 200_000;
const PART_CHARS = 8_000;

const copyName = (documentId: string) => `trainer-share/${documentId}`;
const activeConsent = (documentId: string) =>
  prisma.materialConsent.findFirst({ where: { documentId, purpose: SHARE_PURPOSE, revokedAt: null }, orderBy: { grantedAt: 'desc' } });

/** Every knowledge-base copy of this original: the consent copy and an automatic one (aiaRagIngestion). */
export async function removeCopy(documentId: string): Promise<void> {
  const { count } = await prisma.cdcKnowledgeDocument.deleteMany({ where: { originDocumentId: documentId } });
  if (count > 0) clearKnowledgeIndex();
}

// The check-then-write below is not atomic, and two callers can reach it at once (the ingestion pipeline right after
// READY and grantSharing from the upload request): both saw "no copy yet" and wrote one each. Calls for the same
// document are therefore chained, so the second one finds the first one's copy and returns.
const syncChains = new Map<string, Promise<void>>();

/** Makes the shared copy of a consented, processed document. Idempotent; does nothing without an active consent. */
export function syncSharedCopy(documentId: string): Promise<void> {
  const run = (syncChains.get(documentId) ?? Promise.resolve()).catch(() => undefined).then(() => writeSharedCopy(documentId));
  syncChains.set(documentId, run);
  void run.catch(() => undefined).finally(() => {
    if (syncChains.get(documentId) === run) syncChains.delete(documentId);
  });
  return run;
}

async function writeSharedCopy(documentId: string): Promise<void> {
  const consent = await activeConsent(documentId);
  if (!consent) return;
  if (await prisma.cdcKnowledgeDocument.findFirst({ where: { originConsentId: consent.id }, select: { id: true } })) return;
  const document = await prisma.mentorSourceDocument.findUnique({
    where: { id: documentId },
    select: { status: true, filename: true, course: { select: { organizationId: true } }, chunks: { orderBy: { position: 'asc' }, select: { content: true } } },
  });
  // A company's material is never shared, even with a consent row: one uploader cannot decide that for the company.
  if (!document || document.course.organizationId !== null || document.status !== 'READY' || document.chunks.length === 0) return;
  const text = document.chunks.map((c) => c.content).join('\n\n').slice(0, MAX_SHARED_CHARS);
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += PART_CHARS) parts.push(text.slice(i, i + PART_CHARS));
  await createDocumentRows({
    sourceFilename: copyName(documentId),
    chunks: parts,
    status: 'DRAFT',
    visibility: 'AI_ONLY',
    resourceType: 'MANUAL_UPLOAD',
    createdBy: 'ADMIN',
    title: document.filename.slice(0, 160),
    originDocumentId: documentId,
    originConsentId: consent.id,
  });
  // Withdrawn or deleted while the copy was being written: it must not survive.
  const [still, source] = await Promise.all([
    prisma.materialConsent.findFirst({ where: { id: consent.id, revokedAt: null }, select: { id: true } }),
    prisma.mentorSourceDocument.findUnique({ where: { id: documentId }, select: { id: true } }),
  ]);
  if (!still || !source) await removeCopy(documentId);
}

export async function grantSharing(input: { userId: string; courseId: string; documentId: string; locale: ConsentLocale }): Promise<void> {
  if (!(await activeConsent(input.documentId))) {
    const consent = await prisma.materialConsent.create({
      data: { ...input, purpose: SHARE_PURPOSE, termsVersion: MATERIAL_TERMS_VERSION, textHash: wordingHash(input.locale) },
    });
    await logAdminAction({ action: 'material.consent.grant', targetType: 'MentorSourceDocument', targetId: input.documentId, performedById: input.userId, metadata: { consentId: consent.id, courseId: input.courseId, termsVersion: consent.termsVersion } });
  }
  await syncSharedCopy(input.documentId);
}

export async function revokeSharing(documentId: string, actorId: string | null): Promise<void> {
  const { count } = await prisma.materialConsent.updateMany({ where: { documentId, revokedAt: null }, data: { revokedAt: new Date() } });
  await removeCopy(documentId);
  if (count > 0 && actorId) await logAdminAction({ action: 'material.consent.revoke', targetType: 'MentorSourceDocument', targetId: documentId, performedById: actorId });
}

/** Which of these documents currently have a sharing consent. */
export async function sharedDocumentIds(documentIds: string[]): Promise<Set<string>> {
  const rows = await prisma.materialConsent.findMany({ where: { documentId: { in: documentIds }, revokedAt: null }, select: { documentId: true } });
  return new Set(rows.map((r) => r.documentId));
}
