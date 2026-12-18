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
 * a second course) is skipped instead of duplicated; when the SAME original is re-processed with a new text, its older
 * copy is replaced. A copy an admin moved to the trash stays there: the same text is not brought back.
 * Fault tolerance: queueAiaRagIngestion runs after the upload's response and never throws; a failure is logged only.
 */
import { prisma } from '../../lib/prisma';
import { logAdminAction } from '../account/auditLogService';
import { createDocumentRows } from '../knowledgeBase/documents';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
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

async function deleteAutoDocuments(sourceFilenames: string[]): Promise<void> {
  const names = sourceFilenames.filter(isAutoSourceFilename);
  if (names.length === 0) return;
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { in: names } } }); // chunk rows cascade
  clearKnowledgeIndex();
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
      select: { sourceFilename: true, originConsentId: true },
      distinct: ['sourceFilename'],
    });
    if (earlier.some((doc) => doc.originConsentId)) return { status: 'skipped', reason: 'SHARED_BY_CONSENT', sourceFilename };
    const stale = earlier.map((doc) => doc.sourceFilename).filter((name) => name !== sourceFilename && isAutoSourceFilename(name));

    if (await prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename }, select: { id: true } })) {
      // This exact text is already there (from this original or another one). An older text of THIS original is now outdated.
      await deleteAutoDocuments(stale);
      return { status: 'skipped', reason: 'DUPLICATE', sourceFilename };
    }

    const subject = classifySubject({ courseTitle: material.courseTitle, materialTitle: material.materialTitle, text });
    const folderId = await ensureSourceFolder({ tool: material.sourceTool, containerId: material.containerId, containerTitle: material.courseTitle, subject });
    const rows = await createDocumentRows({
      sourceFilename,
      chunks: packRows(capText(text)),
      folderId,
      status: 'DRAFT',
      visibility: 'AI_ONLY',
      resourceType: 'MANUAL_UPLOAD',
      createdBy: 'ADMIN',
      title: clip(material.materialTitle, 160) || null,
      originDocumentId: material.sourceKey,
    });
    if (material.stillExists && !(await material.stillExists())) {
      await deleteAutoDocuments([sourceFilename]);
      return { status: 'skipped', reason: 'SOURCE_GONE', sourceFilename };
    }
    await deleteAutoDocuments(stale);
    await logAdminAction({
      action: 'knowledge.auto-ingest',
      targetType: 'CdcKnowledgeDocument',
      targetId: sourceFilename,
      performedById: material.uploadedById,
      metadata: { sourceTool: material.sourceTool, sourceKey: material.sourceKey, courseTitle: clip(material.courseTitle, 160), materialTitle: clip(material.materialTitle, 160), fileType: material.fileType, subject, folderId, rows, replaced: stale },
    });
    return { status: stale.length > 0 ? 'replaced' : 'created', sourceFilename, folderId, rows, replaced: stale };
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

/** The original was deleted: its auto copies go too (consent copies are handled by materialRights/sharing.ts). */
export async function removeAutoIngested(sourceKey: string): Promise<number> {
  const { count } = await prisma.cdcKnowledgeDocument.deleteMany({ where: { originDocumentId: sourceKey, sourceFilename: { startsWith: AUTO_PREFIX } } });
  if (count > 0) clearKnowledgeIndex();
  return count;
}
