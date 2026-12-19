/**
 * Aia RAG auto-ingestion - writes one uploaded teaching material into Aia's knowledge base (cdc_knowledge_documents).
 * Exports: AiaRagMaterial, IngestOutcome, SkipReason, isAutoIngestOn, isStaffUploader, ingestIntoAiaRag,
 *          queueAiaRagIngestion, removeAutoIngested.
 * Rules: policy.ts (cleaning, fingerprint, subject). Folders: folders.ts. Callers: sources.ts (the upload hooks).
 *
 * What lands in the knowledge base is a PENDING (DRAFT) + AI_ONLY document: no student, visitor or Aia answer sees it
 * until an admin verifies it in /admin/aia/knowledge, exactly like a curator draft or a consent copy. No embedding is
 * paid before that (embeddingIndex.ts only embeds published documents).
 * Who may feed it: only staff (an admin-team role or the SuperAdmin role). A trainer is promised that CDC uses their
 * material "only to teach this course" (materialRights/terms.ts), so their material reaches the knowledge base only
 * through their own opt-in consent copy (materialRights/sharing.ts), never through this path.
 * Fingerprint: the document is named aia-auto/<sha256 of the cleaned text>, so the same material uploaded again (or to
 * a second course) is skipped instead of duplicated. When the SAME original is re-processed with a new text, that is its next
 * version (knowledgeBase/versioning.ts, canonicalKey "file:aia-auto/<sourceKey>"): the older copy goes to the trash as
 * "ჩანაცვლდა განახლებული ვერსიით" - at once if it was PENDING, when the new one is verified if Aia was already using it.
 * A copy an admin moved to the trash stays there: the same text is not brought back (a merely superseded one may return).
 * Deleting the original removes every copy for good, the trashed versions too (removeAutoIngested).
 * Fault tolerance: queueAiaRagIngestion runs after the upload's response and never throws; a failure is logged only.
 */
import { prisma } from '../../lib/prisma';
import { logAdminAction } from '../account/auditLogService';
import { TRASH_REASON } from '../knowledgeBase/canonical';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
import { trashDocument } from '../knowledgeBase/lifecycle';
import { writeVersionedDocument } from '../knowledgeBase/versioning';
import { ensureSourceFolder } from './folders';
import {
  AUTO_PREFIX,
  autoSourceFilename,
  classifySubject,
  contentHash,
  isAutoSourceFilename,
  MAX_TEXT_CHARS,
  MIN_TEXT_CHARS,
  packRows,
  prepareText,
  SOURCE_TOOLS,
  type SourceTool,
} from './policy';

export interface AiaRagMaterial {
  sourceTool: SourceTool;
  /** Stable id of the original (a MentorSourceDocument id, or iako-profile:<profileId>:<file name>). Deleting the original deletes the copy. */
  sourceKey: string;
  /** The course or assistant profile the material belongs to: one knowledge-base folder each. */
  containerId: string;
  courseTitle: string;
  materialTitle: string;
  /** pdf / docx / url / text ... (for the audit record). */
  fileType: string;
  uploadedById: string;
  text: string;
  /** Asked after the write: false (the original was deleted meanwhile) removes the copy again. */
  stillExists?: () => Promise<boolean>;
}

export type SkipReason = 'DISABLED' | 'UNKNOWN_TOOL' | 'NOT_STAFF' | 'TOO_SHORT' | 'DUPLICATE' | 'SHARED_BY_CONSENT' | 'IN_PROGRESS' | 'SOURCE_GONE';

export type IngestOutcome =
  /** replaced = older versions now in the trash, or (if VERIFIED) serving until this one is verified. */
  | { status: 'created' | 'replaced'; sourceFilename: string; folderId: string | null; rows: number; replaced: string[] }
  | { status: 'skipped'; reason: SkipReason; sourceFilename?: string };

/** On unless AIA_RAG_AUTO_INGEST=false (the switch to stop it without a deploy). */
export const isAutoIngestOn = () => process.env.AIA_RAG_AUTO_INGEST?.trim().toLowerCase() !== 'false';

export async function isStaffUploader(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true, adminRole: true, isBanned: true, deletionRequestedAt: true } });
  return !!user && !user.isBanned && !user.deletionRequestedAt && (user.adminRole !== null || user.role === 'SuperAdmin');
}

// Two hooks can hand over the same text at the same moment (a double-clicked upload); the second one waits for nothing and skips.
const inFlight = new Set<string>();

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

// The stored text ends on a paragraph or word border near the cap, not in the middle of a word.
function capText(text: string): string {
  if (text.length <= MAX_TEXT_CHARS) return text;
  const head = text.slice(0, MAX_TEXT_CHARS);
  const border = Math.max(head.lastIndexOf('\n\n'), head.lastIndexOf(' '));
  return border > MAX_TEXT_CHARS * 0.9 ? head.slice(0, border) : head;
}

/** The identity of one original's copies across versions. */
const canonicalKeyOf = (sourceKey: string) => `file:${AUTO_PREFIX}${sourceKey}`;

// The new text of this original already lives in ANOTHER original's document: this original's own older copies are outdated.
// Its own versions (same key) are left to versioning.ts: a VERIFIED one may be serving while the new text waits for review.
async function trashOutdated(sourceKey: string, holderName: string): Promise<void> {
  const holder = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: holderName }, orderBy: { chunkIndex: 'asc' }, select: { id: true, canonicalKey: true, status: true } });
  // (a text an admin put in the trash replaces nothing: the older copy stays)
  if (!holder || holder.status === 'ARCHIVED' || holder.canonicalKey === canonicalKeyOf(sourceKey)) return;
  const outdated = await prisma.cdcKnowledgeDocument.findMany({
    where: { originDocumentId: sourceKey, originConsentId: null, status: { not: 'ARCHIVED' }, sourceFilename: { startsWith: AUTO_PREFIX, not: holderName } },
    select: { sourceFilename: true },
    distinct: ['sourceFilename'],
  });
  for (const { sourceFilename } of outdated) await trashDocument(sourceFilename, TRASH_REASON.SUPERSEDED, { supersededById: holder.id });
}

export async function ingestIntoAiaRag(material: AiaRagMaterial): Promise<IngestOutcome> {
  if (!isAutoIngestOn()) return { status: 'skipped', reason: 'DISABLED' };
  if (!(SOURCE_TOOLS as readonly string[]).includes(material.sourceTool)) return { status: 'skipped', reason: 'UNKNOWN_TOOL' };
  if (!(await isStaffUploader(material.uploadedById))) return { status: 'skipped', reason: 'NOT_STAFF' };

  const text = prepareText(material.text);
  if (text.length < MIN_TEXT_CHARS) return { status: 'skipped', reason: 'TOO_SHORT' };
  const hash = contentHash(text);
  const sourceFilename = autoSourceFilename(hash);
  if (inFlight.has(hash)) return { status: 'skipped', reason: 'IN_PROGRESS', sourceFilename };
  inFlight.add(hash);
  try {
    // Earlier copies of this same original: a consent copy means the trainer's own opt-in path already covers it.
    const earlier = await prisma.cdcKnowledgeDocument.findMany({
      where: { originDocumentId: material.sourceKey },
      select: { sourceFilename: true, originConsentId: true, canonicalKey: true },
      distinct: ['sourceFilename'],
    });
    if (earlier.some((doc) => doc.originConsentId)) return { status: 'skipped', reason: 'SHARED_BY_CONSENT', sourceFilename };

    // This exact text is already there (from this original or another one), or an admin put it in the trash: never added again.
    // Only a copy that a newer version replaced may come back - the teacher returned to that text.
    const holder = await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename }, select: { status: true, trashedReason: true } });
    if (holder && !(holder.status === 'ARCHIVED' && holder.trashedReason === TRASH_REASON.SUPERSEDED)) {
      await trashOutdated(material.sourceKey, sourceFilename);
      return { status: 'skipped', reason: 'DUPLICATE', sourceFilename };
    }

    // Copies written before versions existed carry a key made from their own name: bring them under this original's identity.
    const canonicalKey = canonicalKeyOf(material.sourceKey);
    if (earlier.some((doc) => isAutoSourceFilename(doc.sourceFilename) && doc.canonicalKey !== canonicalKey)) {
      await prisma.cdcKnowledgeDocument.updateMany({ where: { originDocumentId: material.sourceKey, originConsentId: null, sourceFilename: { startsWith: AUTO_PREFIX } }, data: { canonicalKey } });
    }

    const subject = classifySubject({ courseTitle: material.courseTitle, materialTitle: material.materialTitle, text });
    const folderId = await ensureSourceFolder({ tool: material.sourceTool, containerId: material.containerId, containerTitle: material.courseTitle, subject });
    const chunks = packRows(capText(text));
    const written = await writeVersionedDocument({
      sourceFilename,
      canonicalKey,
      chunks,
      folderId,
      status: 'DRAFT',
      visibility: 'AI_ONLY',
      resourceType: 'MANUAL_UPLOAD',
      createdBy: 'ADMIN',
      title: clip(material.materialTitle, 160) || null,
      originDocumentId: material.sourceKey,
    });
    if (written.outcome === 'DUPLICATE') {
      // The same text under another name (an admin's own upload): one copy is enough.
      await trashOutdated(material.sourceKey, written.sourceFilename);
      return { status: 'skipped', reason: 'DUPLICATE', sourceFilename: written.sourceFilename };
    }
    if (material.stillExists && !(await material.stillExists())) {
      await removeAutoIngested(material.sourceKey);
      return { status: 'skipped', reason: 'SOURCE_GONE', sourceFilename };
    }
    const replaced = [...written.trashed, ...written.waiting];
    await logAdminAction({
      action: 'knowledge.auto-ingest',
      targetType: 'CdcKnowledgeDocument',
      targetId: sourceFilename,
      performedById: material.uploadedById,
      metadata: { sourceTool: material.sourceTool, sourceKey: material.sourceKey, courseTitle: clip(material.courseTitle, 160), materialTitle: clip(material.materialTitle, 160), fileType: material.fileType, subject, folderId, rows: chunks.length, version: written.version, replaced: written.trashed, servingUntilVerified: written.waiting },
    });
    return { status: replaced.length > 0 ? 'replaced' : 'created', sourceFilename, folderId, rows: chunks.length, replaced };
  } finally {
    inFlight.delete(hash);
  }
}

/**
 * Runs the ingestion after the current request has answered. Never rejects: the upload it follows has already succeeded,
 * and a knowledge-base problem must not turn into an upload error. The promise is only for tests and logs.
 */
export function queueAiaRagIngestion(material: AiaRagMaterial | (() => Promise<AiaRagMaterial | null>)): Promise<IngestOutcome | null> {
  return new Promise((resolve) => {
    setImmediate(() => {
      (async () => {
        const resolved = typeof material === 'function' ? await material() : material;
        if (!resolved) return null;
        const outcome = await ingestIntoAiaRag(resolved);
        if (outcome.status !== 'skipped') console.info('[aiaRag] material added for review', resolved.sourceTool, outcome.status, outcome.sourceFilename, `${outcome.rows} rows`);
        else if (!['NOT_STAFF', 'DUPLICATE', 'DISABLED'].includes(outcome.reason)) console.info('[aiaRag] material skipped', resolved.sourceTool, resolved.sourceKey, outcome.reason);
        return outcome;
      })()
        .then(resolve)
        .catch((err) => {
          console.error('[aiaRag] auto-ingest failed (the upload itself is unaffected):', err instanceof Error ? err.message : err);
          resolve(null);
        });
    });
  });
}

/** The original was deleted: its auto copies go too, every version for good, also those in the trash (consent copies are handled by materialRights/sharing.ts). */
export async function removeAutoIngested(sourceKey: string): Promise<number> {
  const { count } = await prisma.cdcKnowledgeDocument.deleteMany({ where: { originDocumentId: sourceKey, sourceFilename: { startsWith: AUTO_PREFIX } } });
  if (count > 0) clearKnowledgeIndex();
  return count;
}
