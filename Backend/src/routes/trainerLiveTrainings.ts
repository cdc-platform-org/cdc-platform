/**
 * Trainer-proposed live trainings & workshops. Mounted inside
 * routes/trainerWorkspace.ts (so under `/api/trainer`, after requireTrainer).
 * Endpoints:
 *   POST /live-trainings              create (unpublished, PENDING_REVIEW)
 *   PUT  /live-trainings/:id          edit a training this trainer created
 *   POST /live-trainings/:id/submit   resubmit after NEEDS_REVISION
 *   POST /live-trainings/:id/thumbnail  multipart "image" (max 10MB)
 *
 * Review rule (user decision 2026-11-21): a trainer's training reaches the
 * public site only after an admin approves it (admin side:
 * routes/admin/adminLiveTrainings.ts POST /:id/review). Every training gets
 * its AI mentor straight away (services/iako/autoTrainingMentorService.ts).
 *
 * After approval the trainer may still change schedule/logistics (dates,
 * meeting link, seats) but not what is sold (title, description, price...):
 * unpublishing a running training would lock enrolled students out, so a
 * content change on an approved training goes through an admin instead.
 */
import { partialUpdate } from '../schemas/partialUpdate';
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import { uploadImage } from '../services/integrations/imageStorage';
import { prisma } from '../lib/prisma';
import { ensureTrainingMentor, refreshTrainingMentorScope } from '../services/iako/autoTrainingMentorService';
import { isForeignEmbed } from '../services/learning/mentorVideoLinks';

const router = Router();
const FOREIGN_VIDEO = 'This video does not belong to your courses.';

const url = z.string().trim().url().max(2000);
const optionalUrl = url.optional().nullable().or(z.literal(''));

const contentFields = {
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(20).max(2000),
  category: z.string().trim().min(2).max(100),
  format: z.enum(['TRAINING', 'WORKSHOP']),
  language: z.enum(['GEORGIAN', 'ENGLISH', 'BOTH']),
  // Minor units (tetri), same as LiveTraining.price. 0 = free.
  price: z.number().int().min(0).max(10_000_000),
  priceType: z.enum(['MONTHLY', 'TOTAL']),
  durationMonths: z.number().int().min(1).max(60).nullable(),
  thumbnailUrl: optionalUrl,
  videoUrl: optionalUrl,
};
const logisticsFields = {
  scheduledAt: z.string().datetime(),
  startDate: z.string().datetime().nullable(),
  endDate: z.string().datetime().nullable(),
  scheduleDays: z.string().trim().max(200).nullable(),
  maxCapacity: z.number().int().min(1).max(10_000),
  meetingUrl: optionalUrl,
};
const CONTENT_KEYS = Object.keys(contentFields) as Array<keyof typeof contentFields>;

const createSchema = z.object({
  ...contentFields,
  durationMonths: contentFields.durationMonths.optional(),
  ...logisticsFields,
  startDate: logisticsFields.startDate.optional(),
  endDate: logisticsFields.endDate.optional(),
  scheduleDays: logisticsFields.scheduleDays.optional(),
}).refine((d) => !d.startDate || !d.endDate || new Date(d.endDate) >= new Date(d.startDate), { message: 'endDate cannot be before startDate.', path: ['endDate'] });

const updateSchema = partialUpdate(z.object({ ...contentFields, ...logisticsFields }))
  .refine((d) => !d.startDate || !d.endDate || new Date(d.endDate) >= new Date(d.startDate), { message: 'endDate cannot be before startDate.', path: ['endDate'] });

function toData(input: z.infer<typeof updateSchema>) {
  const { thumbnailUrl, videoUrl, meetingUrl, scheduledAt, startDate, endDate, ...rest } = input;
  return {
    ...rest,
    ...(thumbnailUrl !== undefined ? { thumbnailUrl: thumbnailUrl || null } : {}),
    ...(videoUrl !== undefined ? { videoUrl: videoUrl || null } : {}),
    ...(meetingUrl !== undefined ? { meetingUrl: meetingUrl || null } : {}),
    ...(scheduledAt !== undefined ? { scheduledAt: new Date(scheduledAt) } : {}),
    ...(startDate !== undefined ? { startDate: startDate ? new Date(startDate) : null } : {}),
    ...(endDate !== undefined ? { endDate: endDate ? new Date(endDate) : null } : {}),
  };
}

router.post('/live-trainings', async (req: Request, res: Response) => {
  const result = createSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  if (await isForeignEmbed(result.data.videoUrl, req.user!.id)) return res.status(403).json({ message: FOREIGN_VIDEO });
  const training = await prisma.$transaction(async (tx) => {
    const created = await tx.liveTraining.create({
      data: {
        ...toData(result.data),
        title: result.data.title, description: result.data.description, category: result.data.category,
        scheduledAt: new Date(result.data.scheduledAt), maxCapacity: result.data.maxCapacity,
        published: false, reviewStatus: 'PENDING_REVIEW', createdByUserId: req.user!.id,
      },
    });
    await tx.liveTrainingTrainerAssignment.create({
      data: { trainerProfileId: req.trainerProfileId!, liveTrainingId: created.id, assignedById: req.user!.id },
    });
    return created;
  });
  // The mentor must not block (or fail) the trainer's save.
  ensureTrainingMentor(training.id).catch((err) => console.error(`[trainerLiveTrainings] mentor setup failed for ${training.id}:`, err));
  res.status(201).json({ data: training });
});

async function loadOwnTraining(req: Request, res: Response) {
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id } });
  if (!training || training.createdByUserId !== req.user!.id) {
    res.status(404).json({ message: 'Live training not found among the trainings you created.' });
    return null;
  }
  return training;
}

router.put('/live-trainings/:id', async (req: Request, res: Response) => {
  const result = updateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const training = await loadOwnTraining(req, res);
  if (!training) return;
  if (training.reviewStatus === 'REJECTED') return res.status(409).json({ code: 'REJECTED', message: 'This training was rejected and can no longer be edited.' });
  const changesContent = CONTENT_KEYS.some((key) => result.data[key] !== undefined);
  if (training.reviewStatus === 'APPROVED' && changesContent) {
    return res.status(409).json({ code: 'APPROVED_CONTENT_LOCKED', message: 'After approval only the schedule, meeting link and seats can be changed. Contact an admin for other changes.' });
  }
  if (result.data.videoUrl !== training.videoUrl && (await isForeignEmbed(result.data.videoUrl, req.user!.id))) return res.status(403).json({ message: FOREIGN_VIDEO });
  const updated = await prisma.liveTraining.update({ where: { id: training.id }, data: toData(result.data) });
  if (result.data.title !== undefined || result.data.description !== undefined || result.data.category !== undefined || result.data.format !== undefined) {
    refreshTrainingMentorScope(updated).catch((err) => console.error(`[trainerLiveTrainings] mentor refresh failed for ${updated.id}:`, err));
  }
  res.json({ data: updated });
});

router.post('/live-trainings/:id/submit', async (req: Request, res: Response) => {
  const training = await loadOwnTraining(req, res);
  if (!training) return;
  if (training.reviewStatus !== 'NEEDS_REVISION') return res.status(409).json({ message: 'Only a training sent back for changes can be resubmitted.' });
  const updated = await prisma.liveTraining.update({ where: { id: training.id }, data: { reviewStatus: 'PENDING_REVIEW' } });
  res.json({ data: updated });
});

// Same limits as the Instructor Studio course thumbnail (10MB, images only).
const imageUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image uploads are allowed.'));
  },
  limits: { fileSize: 10 * 1024 * 1024 },
});

function handleImageUpload(req: Request, res: Response, next: NextFunction) {
  imageUpload.single('image')(req, res, (err: any) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'The image exceeds 10MB. Please choose a smaller file.' });
    return res.status(400).json({ message: err.message || 'Only image uploads are allowed.' });
  });
}

router.post('/live-trainings/:id/thumbnail', handleImageUpload, async (req: Request, res: Response) => {
  if (!req.file) return res.status(400).json({ message: 'No image file was provided.' });
  const training = await loadOwnTraining(req, res);
  if (!training) return;
  if (training.reviewStatus === 'APPROVED' || training.reviewStatus === 'REJECTED') {
    return res.status(409).json({ code: 'APPROVED_CONTENT_LOCKED', message: 'The cover image can only be changed before approval.' });
  }
  const filename = `live-training-${training.id}-${Date.now()}${path.extname(req.file.originalname)}`;
  const thumbnailUrl = await uploadImage({ buffer: req.file.buffer, mimetype: req.file.mimetype, filename, folderName: 'live-training-thumbnails' });
  const updated = await prisma.liveTraining.update({ where: { id: training.id }, data: { thumbnailUrl } });
  res.json({ data: updated });
});

export default router;
