/**
 * Exam violation evidence - storing, listing, signing and deleting the camera frames kept with a violation.
 * Exports: assertAcceptingFrames, recordEvidence, listSubmissionEvidence, getEvidenceDownload, deleteSubmissionEvidence,
 * deleteSessionEvidence, deleteLiveTrainingEvidence, deleteOwnerEvidence, purgeExpiredEvidence, EvidenceView.
 *
 * Who may do what:
 *  - the candidate (opaque submission token, no account) may ADD frames to their own attempt, only after they accepted the
 *    notice (evidenceConsentAt), only while the exam is open and the attempt is running (or ended seconds ago - the violation
 *    that ends an exam submits in the same tick), and only while the feature is on; they can never read a frame back;
 *  - the exam's owner and SUPER_ADMIN / MANAGER admins may list, view (5 minute signed link) and delete. A trainer who owns a
 *    cohort's final exam must still be assigned to that cohort. Admin access to someone else's exam is written to the audit log.
 *    Everyone else gets a 404 as if the frame did not exist.
 * Storage is the private container (space 'private-media'); the database keeps the blob KEY only.
 *
 * Deleting a frame removes the blob, CHECKS that it is really gone, and only then removes the row - a failed blob delete keeps
 * the row so the next run retries instead of leaving a picture nobody can find. Deleting an exam closes it first, so no new
 * frame can arrive between "delete the frames" and "delete the exam".
 */
import { randomUUID } from 'crypto';
import { Prisma, PrismaClient, ProctoringEventType } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { assertPrivateBlobContainer } from '../integrations/privateBlobStorage';
import { requireAssignedTraining, TrainerAccessError } from '../learning/trainerAuthService';
import { getStorage, uploadToSpace } from '../storage';
import { normalizeEvidenceImage } from './image';
import {
  EVIDENCE_AFTER_SUBMIT_MS,
  EVIDENCE_COOLDOWN_MS,
  EVIDENCE_DELETE_PARALLEL,
  EVIDENCE_EVENT_MATCH_MS,
  EVIDENCE_GRACE_MS,
  EVIDENCE_LINK_MINUTES,
  EVIDENCE_MAX_PER_ATTEMPT,
  EVIDENCE_MAX_PER_SESSION,
  EVIDENCE_RESERVED_PER_ATTEMPT,
  EVIDENCE_HARD_MAX_PER_SESSION,
  EVIDENCE_PURGE_BATCH,
  evidenceRetentionDays,
  evidenceSeverity,
  isExamEvidenceEnabled,
} from './policy';
import { EvidenceError } from './types';

type Db = PrismaClient | Prisma.TransactionClient;

const SPACE = 'private-media' as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const CONTAINER_CHECK_MS = 10 * 60 * 1000;

export interface EvidenceView {
  id: string;
  type: ProctoringEventType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  confidence: number | null;
  reason: string | null;
  capturedAt: Date;
  clientDetectedAt: Date | null;
}

interface RecordInput {
  type: ProctoringEventType;
  image: Buffer;
  reason?: string;
  confidence?: number;
  clientDetectedAt?: Date;
}

interface AcceptingSubmission {
  id: string;
  examSessionId: string;
  /** Retention shown to the student at consent; null = attempt predates the column (use the current setting). */
  retentionDays: number | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Candidate side: adding a frame
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Everything that has to be true before a frame is even read from the network: switch on, attempt exists, exam open, attempt
 * still running (inside its duration plus a grace) or submitted moments ago, student consented. The route calls this before it
 * accepts the upload body, so a request that cannot succeed never costs memory; recordEvidence calls it again (also inside the
 * transaction) because the state can change while the picture is being processed.
 */
export async function assertAcceptingFrames(submissionToken: string, db: Db = prisma, now: Date = new Date()): Promise<AcceptingSubmission> {
  if (!isExamEvidenceEnabled()) throw new EvidenceError(403, 'EVIDENCE_DISABLED', 'Saving pictures is not turned on.');
  const submission = await db.examSubmission.findUnique({
    where: { candidateToken: submissionToken },
    select: {
      id: true,
      examSessionId: true,
      status: true,
      startedAt: true,
      completedAt: true,
      evidenceConsentAt: true,
      evidenceRetentionDays: true,
      examSession: { select: { status: true, durationMinutes: true } },
    },
  });
  if (!submission) throw new EvidenceError(404, 'NOT_FOUND', 'Exam attempt not found.');

  const running = submission.status === 'IN_PROGRESS';
  const deadline = submission.startedAt.getTime() + submission.examSession.durationMinutes * 60_000 + EVIDENCE_GRACE_MS;
  const justEnded = !running && !!submission.completedAt && now.getTime() - submission.completedAt.getTime() <= EVIDENCE_AFTER_SUBMIT_MS;
  if ((running && now.getTime() > deadline) || (!running && !justEnded)) {
    throw new EvidenceError(409, 'ATTEMPT_OVER', 'This exam attempt is already over.');
  }
  if (submission.examSession.status !== 'ACTIVE') throw new EvidenceError(409, 'EXAM_CLOSED', 'This exam is closed.');
  if (!submission.evidenceConsentAt) throw new EvidenceError(403, 'NO_CONSENT', 'The notice about saved pictures was not accepted.');
  return { id: submission.id, examSessionId: submission.examSessionId, retentionDays: submission.evidenceRetentionDays };
}

/** Throws 429 when this attempt or this exam already has enough pictures, or one of the same type was taken a moment ago. */
async function assertRoomForFrame(db: Db, submission: AcceptingSubmission, type: ProctoringEventType, now: Date): Promise<void> {
  const [attemptCount, sessionCount, recent] = await Promise.all([
    db.proctoringEvidence.count({ where: { submissionId: submission.id } }),
    db.proctoringEvidence.count({ where: { submission: { examSessionId: submission.examSessionId } } }),
    db.proctoringEvidence.findFirst({
      where: { submissionId: submission.id, type, capturedAt: { gt: new Date(now.getTime() - EVIDENCE_COOLDOWN_MS) } },
      select: { id: true },
    }),
  ]);
  // Past the shared ceiling an attempt still gets its first few pictures (see EVIDENCE_RESERVED_PER_ATTEMPT), up to the hard cap.
  const sessionFull =
    sessionCount >= EVIDENCE_HARD_MAX_PER_SESSION || (sessionCount >= EVIDENCE_MAX_PER_SESSION && attemptCount >= EVIDENCE_RESERVED_PER_ATTEMPT);
  if (attemptCount >= EVIDENCE_MAX_PER_ATTEMPT || sessionFull) {
    throw new EvidenceError(429, 'EVIDENCE_CAP', 'Enough pictures were already saved for this exam.');
  }
  if (recent) throw new EvidenceError(429, 'EVIDENCE_COOLDOWN', 'A picture of this kind was just saved.');
}

let containerCheckedAt = 0;
/** Pictures of people must never land in a container that has become public: check (at most every 10 minutes) before storing. */
async function assertPrivateContainerRecently(): Promise<void> {
  if (Date.now() - containerCheckedAt < CONTAINER_CHECK_MS) return;
  await assertPrivateBlobContainer();
  containerCheckedAt = Date.now();
}

export async function recordEvidence(submissionToken: string, input: RecordInput): Promise<{ id: string; capturedAt: Date }> {
  const submission = await assertAcceptingFrames(submissionToken);
  // Cheap refusals first, so a flood of rejected requests never reaches the image decoder or the storage account.
  await assertRoomForFrame(prisma, submission, input.type, new Date());
  const image = await normalizeEvidenceImage(input.image);
  await assertPrivateContainerRecently();

  const filename = `${randomUUID()}.jpg`;
  const folder = `exam-evidence/${submission.examSessionId}/${submission.id}`;
  // ROW FIRST, blob second. The checks (cap, cooldown, exam still open) and the insert happen in one locked transaction BEFORE
  // anything is stored, so a refused frame never reaches storage at all (no orphan blob, no wasted upload when a burst of the same
  // type races), and a crash after this point leaves a row - which the retention purge finds - instead of a picture nobody
  // knows about. The key is built from server values only (the private space has no extra prefix).
  const row = await prisma.$transaction(
    async (tx) => {
      // Two uploads of one attempt arriving together must not both pass the checks below.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`pev:${submission.id}`}))::text AS locked`;
      const now = new Date();
      // The attempt may have been submitted or the exam closed/deleted while the picture was being processed.
      await assertAcceptingFrames(submissionToken, tx, now);
      await assertRoomForFrame(tx, submission, input.type, now);
      // The violation row is logged by a separate request a moment earlier; link the picture to it when it is there.
      const event = await tx.proctoringEvent.findFirst({
        where: { submissionId: submission.id, type: input.type, occurredAt: { gte: new Date(now.getTime() - EVIDENCE_EVENT_MATCH_MS) }, evidence: { none: {} } },
        orderBy: { occurredAt: 'desc' },
        select: { id: true },
      });
      // Retention: the period named in the notice this student accepted (stored at consent), so raising the setting during an
      // exam never keeps their pictures longer than they were told. Attempts from before that column use the current setting.
      const days = submission.retentionDays ?? evidenceRetentionDays();
      return tx.proctoringEvidence.create({
        data: {
          submissionId: submission.id,
          eventId: event?.id ?? null,
          type: input.type,
          severity: evidenceSeverity(input.type),
          confidence: input.confidence ?? null,
          reason: input.reason ?? null,
          blobKey: `${folder}/${filename}`,
          bytes: image.buffer.length,
          clientDetectedAt: input.clientDetectedAt ?? null,
          capturedAt: now,
          expiresAt: new Date(now.getTime() + days * DAY_MS),
        },
        select: { id: true, capturedAt: true },
      });
    },
    { timeout: 15_000 }
  );

  try {
    const stored = await uploadToSpace(SPACE, { buffer: image.buffer, contentType: 'image/jpeg', filename, folder, cacheControl: 'private, no-store' });
    // Another provider (local dev) may name the object differently: the row must hold the real key or the purge misses it.
    if (stored.key !== `${folder}/${filename}`) await prisma.proctoringEvidence.update({ where: { id: row.id }, data: { blobKey: stored.key } });
  } catch (err) {
    // Nothing was stored: take the row back so the reviewer never sees a picture that is not there.
    await prisma.proctoringEvidence.delete({ where: { id: row.id } }).catch(() => undefined);
    throw err;
  }
  return row;
}

// ---------------------------------------------------------------------------------------------------------------------
// Owner / admin side: reviewing
// ---------------------------------------------------------------------------------------------------------------------

interface ReviewSession {
  businessId: string;
  liveTrainingId: string | null;
}

/**
 * The exam's owner, or a SUPER_ADMIN / MANAGER admin; everyone else is treated as "not found". An owner of a cohort's final
 * exam (a trainer) only counts while still assigned to that cohort. Returns 'ADMIN' when someone else's exam was opened by
 * an admin, so the caller can leave an audit trail.
 */
async function assertCanReview(viewerId: string, session: ReviewSession): Promise<'OWNER' | 'ADMIN'> {
  const viewer = await prisma.user.findUnique({ where: { id: viewerId }, select: { adminRole: true } });
  const isReviewAdmin = viewer?.adminRole === 'SUPER_ADMIN' || viewer?.adminRole === 'MANAGER';
  if (viewerId === session.businessId) {
    if (isReviewAdmin || !session.liveTrainingId) return 'OWNER';
    const trainer = await prisma.trainerProfile.findUnique({ where: { userId: viewerId }, select: { id: true, active: true } });
    if (trainer?.active) {
      try {
        await requireAssignedTraining(trainer.id, session.liveTrainingId);
        return 'OWNER';
      } catch (err) {
        if (!(err instanceof TrainerAccessError)) throw err;
      }
    }
    throw new EvidenceError(404, 'NOT_FOUND', 'Not found.');
  }
  if (isReviewAdmin) return 'ADMIN';
  throw new EvidenceError(404, 'NOT_FOUND', 'Not found.');
}

// An admin opening someone else's candidate pictures must leave a trace: the audit row is written BEFORE anything is returned or
// deleted and a failed write fails the request (logAdminAction would swallow it and the access would go unrecorded).
async function audit(access: 'OWNER' | 'ADMIN', viewerId: string, action: string, targetType: string, targetId: string) {
  if (access !== 'ADMIN') return;
  try {
    await prisma.auditLog.create({ data: { action: `examEvidence.${action}`, targetType, targetId, performedById: viewerId } });
  } catch (err) {
    console.error('[exam-evidence] audit log write failed; admin access refused:', err instanceof Error ? err.message : err);
    throw new EvidenceError(503, 'AUDIT_UNAVAILABLE', 'The access could not be recorded. Please try again.');
  }
}

async function loadReviewableSubmission(viewerId: string, submissionId: string) {
  const submission = await prisma.examSubmission.findUnique({
    where: { id: submissionId },
    select: { id: true, examSession: { select: { businessId: true, liveTrainingId: true } } },
  });
  if (!submission) throw new EvidenceError(404, 'NOT_FOUND', 'Not found.');
  const access = await assertCanReview(viewerId, submission.examSession);
  return { submission, access };
}

export async function listSubmissionEvidence(viewerId: string, submissionId: string): Promise<EvidenceView[]> {
  const { access } = await loadReviewableSubmission(viewerId, submissionId);
  await audit(access, viewerId, 'list', 'ExamSubmission', submissionId);
  return prisma.proctoringEvidence.findMany({
    where: { submissionId },
    orderBy: { capturedAt: 'asc' },
    select: { id: true, type: true, severity: true, confidence: true, reason: true, capturedAt: true, clientDetectedAt: true },
  });
}

/** A short-lived signed link to one picture. Minted per click, so a link that leaks stops working within minutes. */
export async function getEvidenceDownload(viewerId: string, evidenceId: string): Promise<{ url: string; expiresInMinutes: number }> {
  const row = await prisma.proctoringEvidence.findUnique({
    where: { id: evidenceId },
    select: { blobKey: true, submission: { select: { examSession: { select: { businessId: true, liveTrainingId: true } } } } },
  });
  if (!row) throw new EvidenceError(404, 'NOT_FOUND', 'Not found.');
  const access = await assertCanReview(viewerId, row.submission.examSession);
  await audit(access, viewerId, 'view', 'ProctoringEvidence', evidenceId);
  return getStorage(SPACE).getAuthorizedDownload(SPACE, row.blobKey, EVIDENCE_LINK_MINUTES);
}

// ---------------------------------------------------------------------------------------------------------------------
// Deleting
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Removes the blobs and then the rows matching `where`, in batches. A row is deleted only when its blob is verifiably gone
 * (the storage layer hides delete errors, so existence is checked afterwards); otherwise it stays for the next run. The loop
 * walks forward by id so a row that cannot be removed never makes it spin. Returns how many pictures were removed.
 */
async function removeEvidence(where: Prisma.ProctoringEvidenceWhereInput): Promise<number> {
  const storage = getStorage(SPACE);
  let removed = 0;
  let kept = 0;
  let lastId = '';
  for (;;) {
    const batch = await prisma.proctoringEvidence.findMany({
      where: { AND: [where, { id: { gt: lastId } }] },
      orderBy: { id: 'asc' },
      select: { id: true, blobKey: true },
      take: EVIDENCE_PURGE_BATCH,
    });
    if (batch.length === 0) break;
    lastId = batch[batch.length - 1].id;

    const gone: string[] = [];
    for (let i = 0; i < batch.length; i += EVIDENCE_DELETE_PARALLEL) {
      await Promise.all(
        batch.slice(i, i + EVIDENCE_DELETE_PARALLEL).map(async (row) => {
          try {
            await storage.delete(SPACE, row.blobKey);
            if (!(await storage.exists(SPACE, row.blobKey))) gone.push(row.id);
          } catch {
            /* keep the row: the next run tries again */
          }
        })
      );
    }
    kept += batch.length - gone.length;
    if (gone.length > 0) removed += (await prisma.proctoringEvidence.deleteMany({ where: { id: { in: gone } } })).count;
    if (batch.length < EVIDENCE_PURGE_BATCH) break;
  }
  if (kept > 0) console.error(`[exam-evidence] ${kept} picture(s) could not be deleted from storage yet; they stay listed and will be retried`);
  return removed;
}

/**
 * Bulk delete before the parent row (exam / training / account) is deleted: the DB cascade would drop any row whose blob could
 * not be removed, leaving a picture nobody can find or purge. So when anything is left this THROWS and the caller's own delete
 * never runs; the owner retries and the leftovers are retried too.
 */
async function removeAllOrThrow(where: Prisma.ProctoringEvidenceWhereInput): Promise<number> {
  const removed = await removeEvidence(where);
  if ((await prisma.proctoringEvidence.count({ where })) > 0) {
    throw new EvidenceError(502, 'DELETE_INCOMPLETE', 'Some pictures could not be deleted yet. Please try again in a few minutes.');
  }
  return removed;
}

/** Owner / admin: delete every picture of one attempt. Fails loudly if some blob could not be removed, so the UI never claims more than is true. */
export async function deleteSubmissionEvidence(viewerId: string, submissionId: string): Promise<number> {
  const { access } = await loadReviewableSubmission(viewerId, submissionId);
  await audit(access, viewerId, 'delete', 'ExamSubmission', submissionId);
  const removed = await removeEvidence({ submissionId });
  if ((await prisma.proctoringEvidence.count({ where: { submissionId } })) > 0) {
    throw new EvidenceError(502, 'DELETE_INCOMPLETE', 'Some pictures could not be deleted yet. Please try again in a few minutes.');
  }
  return removed;
}

/** Called before an exam is deleted (rows cascade away on their own, blobs would stay). Closes it first so nothing new arrives meanwhile. No access check: the caller already authorised the delete. */
export async function deleteSessionEvidence(examSessionId: string): Promise<number> {
  await prisma.examSession.updateMany({ where: { id: examSessionId }, data: { status: 'CLOSED' } });
  return removeAllOrThrow({ submission: { examSessionId } });
}

/** Before a live training (and with it its final exams) is deleted. */
export async function deleteLiveTrainingEvidence(liveTrainingId: string): Promise<number> {
  await prisma.examSession.updateMany({ where: { liveTrainingId }, data: { status: 'CLOSED' } });
  return removeAllOrThrow({ submission: { examSession: { liveTrainingId } } });
}

/** Before an account is permanently deleted: its exams cascade away, its stored pictures must not outlive it. */
export async function deleteOwnerEvidence(businessId: string): Promise<number> {
  await prisma.examSession.updateMany({ where: { businessId }, data: { status: 'CLOSED' } });
  return removeAllOrThrow({ submission: { examSession: { businessId } } });
}

/**
 * Retention sweep: every picture past its own expiry goes, rows and blobs. Rows made before expiry was recorded fall back to
 * the current retention setting. Runs hourly (server.ts), so a picture lives at most about an hour past its expiry.
 */
export async function purgeExpiredEvidence(now: Date = new Date()): Promise<number> {
  const legacyCutoff = new Date(now.getTime() - evidenceRetentionDays() * DAY_MS);
  return removeEvidence({ OR: [{ expiresAt: { lt: now } }, { expiresAt: null, capturedAt: { lt: legacyCutoff } }] });
}
