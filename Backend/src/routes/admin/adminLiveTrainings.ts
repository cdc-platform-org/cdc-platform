/**
 * Express router mounted at `/api/admin/live-trainings` (see server.ts).
 * Endpoints:
 *   POST /upload-image
 *   GET /
 *   POST /
 *   POST /generate-workspace
 *   PUT /:id
 *   POST /:id/review
 *   POST /:id/regenerate-synopsis
 *   DELETE /:id
 *   GET /:id/leads
 *   PATCH /leads/:leadId
 *   GET /:id/enrollments
 *   POST /:id/grant
 *   POST /:id/enrollments/:enrollmentId/complete
 *   POST /:id/complete-all
 *   GET /:id/exam-sessions
 *   POST /:id/exam-sessions
 *   PATCH /:id/exam-sessions/:sessionId
 *   DELETE /:id/exam-sessions/:sessionId
 *   GET /:id/leads/export
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { hideMoneyFromNonSuperAdmin } from '../../middleware/moneyVisibility';
import { logAdminAction } from '../../services/account/auditLogService';
import { notifyLiveTrainingPublished } from '../../services/updateNotifications';
import { sendLiveTrainingEnrollmentEmail } from '../../services/integrations/emailService';
import { sendRegistrationStatusWhatsApp, formatWhatsAppDate } from '../../services/integrations/whatsappService';
import { uploadImage } from '../../services/integrations/imageStorage';
import { BunnyStorageUploadError } from '../../services/integrations/bunnyStorage';
import {
  liveTrainingCreateSchema,
  liveTrainingUpdateSchema,
  liveTrainingLeadUpdateSchema,
} from '../../schemas/liveTrainingSchemas';
import { completeLiveTrainingEnrollment } from '../../services/learning/liveTrainingCompletionService';
import { createExamSessionSchema, updateExamSessionSchema } from '../../schemas/examProctoringSchemas';
import { processLiveTrainingSynopsis } from '../../services/learning/liveTrainingSynopsisService';
import { generateExamQuestions, ExamProctoringAiError, isExamProctoringConfigured } from '../../services/exams/examProctoringService';
import { deleteLiveTrainingEvidence, deleteSessionEvidence } from '../../services/examEvidence';
import { setupCourseWorkspace } from '../../services/ai/googleAgentService';
import { withCurrentLiveTrainingPrice, validateLiveTrainingDiscount, LiveTrainingPricingInput } from '../../services/learning/liveTrainingPricing';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin);

// Same buffered-straight-to-Bunny pattern as adminStudioCases.ts's own
// /upload-image — a plain marketing cover photo, no Sharp processing.
const imageUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image uploads are allowed.'));
  },
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

router.post(
  '/upload-image',
  (req: Request, res: Response, next) => {
    imageUpload.single('image')(req, res, (err: any) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'The photo exceeds 10MB. Please choose a smaller file.' });
      }
      return res.status(400).json({ message: err.message || 'Only image uploads are allowed.' });
    });
  },
  async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    const filename = `live-training-${Date.now()}-${crypto.randomUUID()}${path.extname(req.file.originalname)}`;
    try {
      const url = await uploadImage({ buffer: req.file.buffer, mimetype: req.file.mimetype, folderName: 'live-trainings', filename });
      res.status(201).json({ data: { url } });
    } catch (err) {
      const message = err instanceof BunnyStorageUploadError ? err.message : 'Image upload failed. Please try again.';
      res.status(500).json({ message });
    }
  }
);

// Counts leads + non-cancelled enrollments together — same reasoning as the
// public liveTrainings.ts's own withCapacity (two independent registration
// paths, one seat pool). COMPLETED still counts: a finished cohort seat was
// still used, only CANCELLED frees it back up.
const enrollmentCountSelect = { where: { status: { not: 'CANCELLED' as const } } };

function withCapacity<T extends { minCapacity: number; maxCapacity: number; _count: { leads: number; enrollments: number } }>(training: T) {
  const { _count, ...rest } = training;
  const registeredCount = _count.leads + _count.enrollments;
  return {
    ...rest,
    registeredCount,
    seatsRemaining: Math.max(0, training.maxCapacity - registeredCount),
    isFull: registeredCount >= training.maxCapacity,
    minThresholdMet: registeredCount >= training.minCapacity,
  };
}

// Composed the same order every route in this file applies them —
// withCapacity first (needs the raw `_count` include), then the pricing
// shape on top, so the admin list/detail responses carry currentPrice/
// saleActive alongside registeredCount/seatsRemaining.
function withCapacityAndPrice<
  T extends { minCapacity: number; maxCapacity: number; _count: { leads: number; enrollments: number } } & LiveTrainingPricingInput
>(training: T) {
  return withCurrentLiveTrainingPrice(withCapacity(training));
}

router.get('/', async (_req: Request, res: Response) => {
  const trainings = await prisma.liveTraining.findMany({
    include: { _count: { select: { leads: true, enrollments: enrollmentCountSelect } } },
    orderBy: { scheduledAt: 'desc' },
  });
  res.json({ data: trainings.map(withCapacityAndPrice) });
});

router.post('/', async (req: Request, res: Response) => {
  const result = liveTrainingCreateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const discountError = validateLiveTrainingDiscount(result.data.price ?? null, result.data.discountPercent, result.data.isOnSale ?? false);
  if (discountError) return res.status(400).json({ message: discountError });
  const { thumbnailUrl, thumbnailUrlEn, videoUrl, meetingUrl, classroomUrl, recordingUrl, trainerVideoUrl, mediaConsentFormUrl, startDate, endDate, discountEndDate, ...rest } = result.data;
  const training = await prisma.liveTraining.create({
    data: {
      ...rest,
      thumbnailUrl: thumbnailUrl || null,
      thumbnailUrlEn: thumbnailUrlEn || null,
      videoUrl: videoUrl || null,
      meetingUrl: meetingUrl || null,
      classroomUrl: classroomUrl || null,
      recordingUrl: recordingUrl || null,
      trainerVideoUrl: trainerVideoUrl || null,
      mediaConsentFormUrl: mediaConsentFormUrl || null,
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
      discountEndDate: discountEndDate ? new Date(discountEndDate) : null,
      scheduledAt: new Date(result.data.scheduledAt),
    },
    include: { _count: { select: { leads: true, enrollments: enrollmentCountSelect } } },
  });
  await logAdminAction({ action: 'liveTraining.create', targetType: 'LiveTraining', targetId: training.id, performedById: req.user!.id });
  // Created already published = its first publish (background job, the response does not wait for e-mails).
  if (training.published) notifyLiveTrainingPublished(training.id);
  // Fire-and-forget — never blocks this response. See
  // liveTrainingSynopsisService.ts for the pipeline; a create with a
  // recordingUrl already attached (rare, but the schema allows it) still
  // gets a synopsis without a separate edit-and-save round trip.
  if (training.recordingUrl) {
    processLiveTrainingSynopsis(training.id, training.recordingUrl).catch((err) =>
      console.error(`[adminLiveTrainings] synopsis kickoff failed for ${training.id}:`, err)
    );
  }
  res.status(201).json({ data: withCapacityAndPrice(training) });
});

// ============================================================
// "✨ ავტომატური გენერაცია (AI Workspace)" — the admin form's on-demand
// generate button (both for a brand-new, not-yet-saved training and for
// re-generating an existing one). Deliberately takes the details straight
// from the form rather than a training id: this only ever produces links
// to PRE-FILL the form's own meetingUrl/classroomUrl inputs, which the
// admin can still edit or clear before the normal create/save request
// persists anything — no training record is read or written here, so a
// training that doesn't exist yet (still being drafted) works identically
// to editing an existing one.
// ============================================================
const generateWorkspaceSchema = z.object({
  title: z.string().trim().min(3).max(200),
  scheduledAt: z.string().datetime(),
  category: z.string().trim().max(100).optional(),
});

router.post('/generate-workspace', async (req: Request, res: Response) => {
  const result = generateWorkspaceSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const workspace = await setupCourseWorkspace({
    title: result.data.title,
    scheduledAt: new Date(result.data.scheduledAt),
    category: result.data.category,
  });
  await logAdminAction({
    action: 'liveTraining.workspace.generate',
    targetType: 'LiveTraining',
    targetId: 'draft',
    performedById: req.user!.id,
    metadata: { title: result.data.title, meetingUrlGenerated: !!workspace.meetingUrl, classroomUrlGenerated: !!workspace.classroomUrl, errors: workspace.errors },
  });
  res.json({ data: workspace });
});

router.put('/:id', async (req: Request, res: Response) => {
  const result = liveTrainingUpdateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { thumbnailUrl, thumbnailUrlEn, videoUrl, meetingUrl, classroomUrl, recordingUrl, trainerVideoUrl, mediaConsentFormUrl, startDate, endDate, discountEndDate, scheduledAt, ...rest } = result.data;
  try {
    const needsExisting = recordingUrl !== undefined || result.data.price !== undefined || result.data.discountPercent !== undefined || result.data.isOnSale !== undefined;
    const existing = needsExisting
      ? await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { recordingUrl: true, price: true, discountPercent: true, isOnSale: true } })
      : null;
    if (!existing && needsExisting) return res.status(404).json({ message: 'Live training not found.' });

    // Validated against the post-update effective values (incoming field if
    // present, otherwise whatever's already stored) — a PUT that only
    // touches, say, isOnSale must still be checked against the training's
    // existing price/discountPercent, not skip validation just because this
    // particular request didn't resend them.
    if (needsExisting) {
      const effectivePrice = result.data.price !== undefined ? result.data.price : existing!.price;
      const effectiveDiscountPercent = result.data.discountPercent !== undefined ? result.data.discountPercent : existing!.discountPercent;
      const effectiveIsOnSale = result.data.isOnSale !== undefined ? result.data.isOnSale : existing!.isOnSale;
      const discountError = validateLiveTrainingDiscount(effectivePrice, effectiveDiscountPercent, effectiveIsOnSale);
      if (discountError) return res.status(400).json({ message: discountError });
    }

    // Only a switch from hidden to published announces the workshop; re-saving an already published one does not.
    const wasPublished = result.data.published === true
      ? (await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { published: true } }))?.published ?? true
      : true;
    const training = await prisma.liveTraining.update({
      where: { id: req.params.id },
      data: {
        ...rest,
        ...(thumbnailUrl !== undefined ? { thumbnailUrl: thumbnailUrl || null } : {}),
        ...(thumbnailUrlEn !== undefined ? { thumbnailUrlEn: thumbnailUrlEn || null } : {}),
        ...(videoUrl !== undefined ? { videoUrl: videoUrl || null } : {}),
        ...(meetingUrl !== undefined ? { meetingUrl: meetingUrl || null } : {}),
        ...(classroomUrl !== undefined ? { classroomUrl: classroomUrl || null } : {}),
        ...(recordingUrl !== undefined ? { recordingUrl: recordingUrl || null } : {}),
        ...(trainerVideoUrl !== undefined ? { trainerVideoUrl: trainerVideoUrl || null } : {}),
        ...(mediaConsentFormUrl !== undefined ? { mediaConsentFormUrl: mediaConsentFormUrl || null } : {}),
        ...(startDate !== undefined ? { startDate: startDate ? new Date(startDate) : null } : {}),
        ...(endDate !== undefined ? { endDate: endDate ? new Date(endDate) : null } : {}),
        ...(discountEndDate !== undefined ? { discountEndDate: discountEndDate ? new Date(discountEndDate) : null } : {}),
        ...(scheduledAt !== undefined ? { scheduledAt: new Date(scheduledAt) } : {}),
      },
      include: { _count: { select: { leads: true, enrollments: enrollmentCountSelect } } },
    });
    // Publishing a trainer-proposed training from the normal edit form
    // counts as approving it (same outcome as POST /:id/review APPROVE).
    if (result.data.published === true && training.reviewStatus && training.reviewStatus !== 'APPROVED') {
      await prisma.liveTraining.update({ where: { id: training.id }, data: { reviewStatus: 'APPROVED', reviewNote: null } });
      training.reviewStatus = 'APPROVED';
    }
    await logAdminAction({ action: 'liveTraining.update', targetType: 'LiveTraining', targetId: training.id, performedById: req.user!.id });
    if (result.data.published === true && !wasPublished) notifyLiveTrainingPublished(training.id);
    // Fire-and-forget, only when recordingUrl actually changed to a new
    // truthy value — never blocks this response, and never re-runs the
    // (real Gemini cost, real time) pipeline just because an admin re-saved
    // the form with the same link or edited an unrelated field.
    if (training.recordingUrl && training.recordingUrl !== existing?.recordingUrl) {
      processLiveTrainingSynopsis(training.id, training.recordingUrl).catch((err) =>
        console.error(`[adminLiveTrainings] synopsis kickoff failed for ${training.id}:`, err)
      );
    }
    res.json({ data: withCapacityAndPrice(training) });
  } catch (err: any) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Live training not found.' });
    // Issued certificates must stay verifiable (onDelete: Restrict).
    if (err.code === 'P2003') return res.status(409).json({ message: 'Certificates were issued for this training, so it cannot be deleted. Unpublish it instead.' });
    throw err;
  }
});

// ============================================================
// Review of a trainer-proposed training (LiveTraining.reviewStatus set —
// see routes/trainerLiveTrainings.ts). APPROVE publishes it; the other two
// keep it hidden and show the note to the trainer on their dashboard.
// ============================================================
const reviewSchema = z.object({
  action: z.enum(['APPROVE', 'REQUEST_REVISION', 'REJECT']),
  note: z.string().trim().max(2000).optional(),
}).refine((d) => d.action === 'APPROVE' || !!d.note, { message: 'Write a note for the trainer.', path: ['note'] });

router.post('/:id/review', async (req: Request, res: Response) => {
  const result = reviewSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const existing = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { id: true, reviewStatus: true, published: true } });
  if (!existing) return res.status(404).json({ message: 'Live training not found.' });
  if (!existing.reviewStatus) return res.status(400).json({ message: 'This training was created by an admin and has no review.' });
  const { action, note } = result.data;
  const data = action === 'APPROVE'
    ? { reviewStatus: 'APPROVED' as const, published: true, reviewNote: null }
    : { reviewStatus: action === 'REJECT' ? 'REJECTED' as const : 'NEEDS_REVISION' as const, published: false, reviewNote: note ?? null };
  const training = await prisma.liveTraining.update({
    where: { id: existing.id }, data,
    include: { _count: { select: { leads: true, enrollments: enrollmentCountSelect } } },
  });
  await logAdminAction({ action: `liveTraining.review.${action.toLowerCase()}`, targetType: 'LiveTraining', targetId: training.id, performedById: req.user!.id, metadata: { note: note ?? null } });
  if (action === 'APPROVE' && !existing.published) notifyLiveTrainingPublished(training.id);
  res.json({ data: withCapacityAndPrice(training) });
});

// Explicit re-run, independent of the auto-trigger in PUT above — for the
// admin UI's "✨ Regenerate AI Synopsis" button (e.g. after editing the
// recording, or retrying a FAILED run without having to re-paste the same
// URL to trip the change-detection in PUT).
router.post('/:id/regenerate-synopsis', async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { id: true, recordingUrl: true } });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });
  if (!training.recordingUrl) return res.status(400).json({ message: 'This training has no recording URL set yet.' });

  processLiveTrainingSynopsis(training.id, training.recordingUrl).catch((err) =>
    console.error(`[adminLiveTrainings] synopsis regenerate failed for ${training.id}:`, err)
  );
  res.status(202).json({ data: { synopsisStatus: 'PROCESSING' } });
});

// AUDIT NOTE (fixed): LiveTrainingEnrollment/LiveTrainingLead both cascade-
// delete with their LiveTraining (unlike Course, where CourseEnrollment/
// Certificate/CoursePurchase are all onDelete: Restrict — a course with
// active students genuinely cannot be deleted). Deleting a training used to
// silently wipe every enrollment record, including COMPLETED ones, with no
// warning at all. Not changed to a schema-level Restrict (would need a
// migration for what's otherwise a same-session safety pass) — an
// application-level guard gets the same outcome: an admin who really wants
// to delete a training with real enrollments can still do so with
// `?force=true`, but the accidental/uninformed case is stopped cold.
router.delete('/:id', async (req: Request, res: Response) => {
  const enrollmentCount = await prisma.liveTrainingEnrollment.count({ where: { liveTrainingId: req.params.id } });
  if (enrollmentCount > 0 && req.query.force !== 'true') {
    return res.status(409).json({
      message: `This training has ${enrollmentCount} enrollment(s), including completion history. Deleting it will permanently erase them. Pass ?force=true to confirm.`,
      enrollmentCount,
    });
  }
  try {
    await deleteLiveTrainingEvidence(req.params.id); // its final exams' camera frames (services/examEvidence)
    await prisma.liveTraining.delete({ where: { id: req.params.id } });
    await logAdminAction({ action: 'liveTraining.delete', targetType: 'LiveTraining', targetId: req.params.id, performedById: req.user!.id });
    res.status(204).send();
  } catch (err: any) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Live training not found.' });
    throw err;
  }
});

// ============================================================
// LEADS — per-training registration queue.
// ============================================================

router.get('/:id/leads', async (req: Request, res: Response) => {
  const leads = await prisma.liveTrainingLead.findMany({
    where: { liveTrainingId: req.params.id },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ data: leads });
});

router.patch('/leads/:leadId', async (req: Request, res: Response) => {
  const result = liveTrainingLeadUpdateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  try {
    const lead = await prisma.liveTrainingLead.update({ where: { id: req.params.leadId }, data: result.data });
    await logAdminAction({ action: 'liveTraining.lead.update', targetType: 'LiveTrainingLead', targetId: lead.id, performedById: req.user!.id });
    res.json({ data: lead });
  } catch (err: any) {
    if (err.code === 'P2025') return res.status(404).json({ message: 'Lead not found.' });
    throw err;
  }
});

// ============================================================
// ENROLLMENTS — the real, account-based cohort roster (distinct from the
// anonymous leads queue above). This is what a future cohort-exam builder
// or any other roster-scoped feature should read from.
// ============================================================

router.get('/:id/enrollments', async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });

  const enrollments = await prisma.liveTrainingEnrollment.findMany({
    where: { liveTrainingId: req.params.id },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { enrolledAt: 'desc' },
  });
  res.json({ data: enrollments });
});

// ============================================================
// MANUAL ENROLLMENT GRANTING — admin override for bank-transfer/offline
// payments that never went through online checkout or the self-serve free
// enroll flow. Same posture as adminFinance.ts's course-access/grant: takes
// either the student's email or their account id (whichever the admin has
// on hand — a bank transfer receipt usually only has an email), upserts
// straight to ACTIVE so re-granting a CANCELLED row reactivates it instead
// of erroring on the unique (userId, liveTrainingId) constraint.
// ============================================================
const grantEnrollmentSchema = z
  .object({
    userEmail: z.string().email().optional(),
    userId: z.string().min(1).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .refine((data) => !!data.userEmail || !!data.userId, {
    message: 'Provide either userEmail or userId.',
    path: ['userEmail'],
  });

router.post('/:id/grant', async (req: Request, res: Response) => {
  const result = grantEnrollmentSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const [user, training] = await Promise.all([
    result.data.userId
      ? prisma.user.findUnique({ where: { id: result.data.userId } })
      : prisma.user.findUnique({ where: { email: result.data.userEmail! } }),
    prisma.liveTraining.findUnique({ where: { id: req.params.id } }),
  ]);
  if (!user) return res.status(404).json({ message: 'No user found with that email/id.' });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });

  const before = await prisma.liveTrainingEnrollment.findUnique({
    where: { userId_liveTrainingId: { userId: user.id, liveTrainingId: training.id } },
  });
  const isNewEnrollment = !before || before.status !== 'ACTIVE';

  const enrollment = await prisma.liveTrainingEnrollment.upsert({
    where: { userId_liveTrainingId: { userId: user.id, liveTrainingId: training.id } },
    update: { status: 'ACTIVE' },
    create: { userId: user.id, liveTrainingId: training.id, status: 'ACTIVE' },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  await logAdminAction({
    action: 'liveTraining.enrollment.manual-grant',
    targetType: 'LiveTrainingEnrollment',
    targetId: `${user.id}:${training.id}`,
    performedById: req.user!.id,
    metadata: { note: result.data.note, trainingTitle: training.title, userEmail: user.email },
  });
  // Same "only on a genuinely fresh activation" gate as
  // liveTrainingSaleService.completeLiveTrainingPurchase — re-granting an
  // already-ACTIVE enrollment (e.g. correcting the note) must not re-send it.
  // No `locale` param — this is the ADMIN's own request, not the student's;
  // req.user here is whoever is granting the seat, so their Accept-Language
  // would misrepresent the recipient's actual preference. Defaults to
  // Georgian, same untracked-locale fallback as the payment-webhook path.
  if (isNewEnrollment) {
    sendLiveTrainingEnrollmentEmail({
      email: user.email,
      userName: user.name,
      courseTitle: training.title,
      startDate: training.startDate,
      meetLink: training.meetingUrl,
      classroomLink: training.classroomUrl,
    }).catch((err) => console.error('[adminLiveTrainings] sendLiveTrainingEnrollmentEmail failed:', err));
    if (user.phone) {
      sendRegistrationStatusWhatsApp({
        phone: user.phone,
        firstName: user.name,
        itemTitle: training.title,
        scheduleText: formatWhatsAppDate(training.startDate, 'ka'),
        paymentStatus: 'PAID',
        accessNote:
          training.meetingUrl || training.classroomUrl
            ? [training.meetingUrl, training.classroomUrl].filter(Boolean).join(' | ')
            : undefined,
      }).catch((err: unknown) => console.error('[adminLiveTrainings] sendRegistrationStatusWhatsApp failed:', err));
    }
  }
  res.status(201).json({ data: enrollment });
});

// ============================================================
// COMPLETION — marks a cohort seat as finished, and as a side effect grants
// CDC Graduate status (isVerifiedGraduate — unlimited forum posting, the
// Employment Forum) plus a congrats notification/email. See
// graduateStatusService.grantGraduateStatus; idempotent for a student who
// is already a graduate from an earlier course exam pass.
// ============================================================
// Shared with the trainer workspace; also issues the certificate.
function completeEnrollment(
  enrollment: { id: string; userId: string; liveTrainingId: string; status: string },
  trainingTitle: string,
  performedById: string
) {
  return completeLiveTrainingEnrollment(enrollment, trainingTitle, performedById, 'admin');
}

router.post('/:id/enrollments/:enrollmentId/complete', async (req: Request, res: Response) => {
  const [enrollment, training] = await Promise.all([
    prisma.liveTrainingEnrollment.findUnique({ where: { id: req.params.enrollmentId } }),
    prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { title: true } }),
  ]);
  if (!enrollment || enrollment.liveTrainingId !== req.params.id) {
    return res.status(404).json({ message: 'Enrollment not found.' });
  }
  if (!training) return res.status(404).json({ message: 'Live training not found.' });
  if (enrollment.status === 'COMPLETED') {
    return res.status(400).json({ message: 'This enrollment is already marked completed.' });
  }

  const updated = await completeEnrollment(enrollment, training.title, req.user!.id);
  res.json({ data: updated });
});

// Bulk variant for the common case — a whole cohort finishes on the same
// date. Only touches ACTIVE rows; a CANCELLED enrollment is never silently
// resurrected into COMPLETED.
router.post('/:id/complete-all', async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { title: true } });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });

  const active = await prisma.liveTrainingEnrollment.findMany({
    where: { liveTrainingId: req.params.id, status: 'ACTIVE' },
  });

  const completed = [];
  for (const enrollment of active) {
    completed.push(await completeEnrollment(enrollment, training.title, req.user!.id));
  }
  res.json({ data: { completedCount: completed.length } });
});

// ============================================================
// FINAL EXAM — reuses the same AI question generator and candidate-token
// link mechanism as the standalone Business exam-proctoring tool
// (routes/examProctoring.ts), just created here so a SUPER_ADMIN/MANAGER
// admin (who has no Client-role account) can generate and share a cohort's
// final exam directly from this panel. The public candidate-facing routes
// under /exam-proctoring/candidate/:token already work unmodified for a
// session created this way.
// ============================================================
router.get('/:id/exam-sessions', async (req: Request, res: Response) => {
  const sessions = await prisma.examSession.findMany({
    where: { liveTrainingId: req.params.id },
    include: { _count: { select: { submissions: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ data: sessions });
});

router.post('/:id/exam-sessions', async (req: Request, res: Response) => {
  if (!isExamProctoringConfigured()) {
    return res.status(501).json({ message: 'AI Exam generation is not configured on this server.' });
  }
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { id: true } });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });

  const result = createExamSessionSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  let generated;
  try {
    generated = await generateExamQuestions({
      topic: result.data.topic,
      mcqCount: result.data.mcqCount,
      rawContent: result.data.rawContent,
      includeCodeQuestion: result.data.includeCodeQuestion,
    });
  } catch (err) {
    const message = err instanceof ExamProctoringAiError ? err.message : 'Failed to generate exam questions.';
    const status = err instanceof ExamProctoringAiError ? err.status : 502;
    return res.status(status).json({ message });
  }

  const session = await prisma.examSession.create({
    data: {
      businessId: req.user!.id,
      liveTrainingId: training.id,
      title: result.data.title,
      description: result.data.description ?? null,
      topic: result.data.topic,
      rawContent: result.data.rawContent ?? null,
      mcqCount: result.data.mcqCount,
      durationMinutes: result.data.durationMinutes,
      questions: {
        create: generated.map((q) => ({
          order: q.order,
          type: q.type,
          question: q.question,
          options: q.type === 'MCQ' ? q.options : undefined,
          correctAnswer: q.type === 'MCQ' ? q.correctAnswer : q.rubric,
          explanation: q.type === 'MCQ' ? (q.explanation ?? null) : null,
        })),
      },
    },
    include: { questions: { orderBy: { order: 'asc' } } },
  });
  await logAdminAction({
    action: 'liveTraining.examSession.create',
    targetType: 'ExamSession',
    targetId: session.id,
    performedById: req.user!.id,
    metadata: { liveTrainingId: training.id, title: session.title },
  });
  res.status(201).json({ data: session });
});

async function loadTrainingExamSession(trainingId: string, sessionId: string) {
  const session = await prisma.examSession.findUnique({ where: { id: sessionId } });
  if (!session || session.liveTrainingId !== trainingId) return null;
  return session;
}

router.patch('/:id/exam-sessions/:sessionId', async (req: Request, res: Response) => {
  const session = await loadTrainingExamSession(req.params.id, req.params.sessionId);
  if (!session) return res.status(404).json({ message: 'Exam session not found.' });

  const result = updateExamSessionSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const updated = await prisma.examSession.update({ where: { id: session.id }, data: result.data });
  res.json({ data: updated });
});

router.delete('/:id/exam-sessions/:sessionId', async (req: Request, res: Response) => {
  const session = await loadTrainingExamSession(req.params.id, req.params.sessionId);
  if (!session) return res.status(404).json({ message: 'Exam session not found.' });

  await deleteSessionEvidence(session.id); // stored camera frames would outlive the cascade (services/examEvidence)
  await prisma.examSession.delete({ where: { id: session.id } });
  res.status(204).send();
});

// Minimal hand-rolled CSV — the export is always name/email/phone/status/
// note/date, never arbitrary user-authored columns, so a library would be
// pure overhead. Quotes every field and escapes embedded quotes, which is
// the one thing that actually needs care (a name/note with a comma or
// quote in it must not corrupt the column layout).
function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

router.get('/:id/leads/export', async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { title: true } });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });

  const leads = await prisma.liveTrainingLead.findMany({
    where: { liveTrainingId: req.params.id },
    orderBy: { createdAt: 'desc' },
  });

  const header = ['Name', 'Email', 'Phone', 'Status', 'Note', 'Registered At'];
  const rows = leads.map((l) =>
    [l.name, l.email ?? '', l.phone, l.status, l.adminNote ?? '', l.createdAt.toISOString()].map(csvEscape).join(',')
  );
  const csv = [header.map(csvEscape).join(','), ...rows].join('\r\n');

  const filename = `${training.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-leads.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  // BOM so Excel (still the realistic destination for this export) renders
  // Georgian text correctly instead of mangling it as Latin-1.
  res.send('﻿' + csv);
});

export default router;
