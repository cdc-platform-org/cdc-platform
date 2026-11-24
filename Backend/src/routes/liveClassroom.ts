/**
 * @fileoverview HTTP endpoints for the Live Interactive Classroom.
 */

import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { z } from 'zod';
import {
  upsertStudentScreenFrame,
  removeStudentScreenFrame,
  getActiveClassroomScreens,
  finalizeRecordingAndNotifyStudents,
  getClassroomRecordings,
  uploadClassroomRecording,
  listClassroomMessages,
  postClassroomMessage,
  hideClassroomMessage,
  ClassroomChatError,
  recordClassroomPresence,
  MAX_SCREEN_FRAME_CHARS,
  PRESENCE_HEARTBEAT_SECONDS,
} from '../services/liveClassroomService';
import { isMeetingLinkVisible } from '../services/learning/liveTrainingMeetingLink';

const router = Router();

async function classroomAccess(req: Request, res: Response, next: NextFunction) {
  const trainingId = req.params.trainingId;
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { adminRole: true, role: true } });
  const trainer = await prisma.liveTrainingTrainerAssignment.findFirst({
    where: { liveTrainingId: trainingId, trainerProfile: { userId: req.user!.id, active: true } },
  });
  const canManage = !!user?.adminRole || user?.role === 'SuperAdmin' || !!trainer;
  const enrollment = canManage ? true : await prisma.liveTrainingEnrollment.findFirst({
    where: { liveTrainingId: trainingId, userId: req.user!.id, status: { in: ['ACTIVE', 'COMPLETED'] } },
  });
  if (!enrollment) return res.status(403).json({ message: 'Classroom enrollment is required.' });
  if ((req.path.endsWith('/recording-complete') || req.path.endsWith('/recordings/upload')) && !canManage) {
    return res.status(403).json({ message: 'Only the assigned trainer or an administrator may publish recordings.' });
  }
  res.locals.canManageClassroom = canManage;
  res.locals.isAssignedTrainer = !!trainer;
  next();
}

router.use('/:trainingId', authenticate, requireNotBannedOrDeleted, classroomAccess);

const recordingUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
router.post('/:trainingId/recordings/upload', (req: Request, res: Response, next: NextFunction) => {
  recordingUpload.single('file')(req, res, (error) => {
    if (error) return res.status(400).json({ message: 'Recording upload rejected (maximum 100 MB).' });
    next();
  });
}, async (req: Request, res: Response) => {
  if (!req.file || !['video/webm', 'video/mp4'].includes(req.file.mimetype)) {
    return res.status(400).json({ message: 'A WebM or MP4 recording is required.' });
  }
  const recordingUrl = await uploadClassroomRecording(req.params.trainingId, req.file.buffer, req.file.mimetype);
  const record = await finalizeRecordingAndNotifyStudents({ trainingId: req.params.trainingId, recordingUrl, recordedBy: req.user!.email });
  return res.status(201).json({ record });
});

const screenFrameSchema = z.object({
  // Only an inline JPEG/PNG/WebP snapshot is accepted — never a remote URL.
  imageDataUrl: z.string().max(MAX_SCREEN_FRAME_CHARS).regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/),
  studentName: z.string().trim().max(120).optional(),
  activeTool: z.string().trim().max(80).optional(),
});

router.post('/:trainingId/screen-frame', async (req: Request, res: Response) => {
  const parsed = screenFrameSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'A JPEG, PNG or WebP snapshot (data URL) is required.' });
  const frame = await upsertStudentScreenFrame(req.params.trainingId, {
    userId: req.user!.id,
    studentName: parsed.data.studentName || req.user!.email.split('@')[0],
    studentEmail: req.user!.email,
    imageDataUrl: parsed.data.imageDataUrl,
    activeTool: parsed.data.activeTool,
  });
  return res.json({ ok: true, updatedAt: frame.updatedAt });
});

router.delete('/:trainingId/screen-frame', async (req: Request, res: Response) => {
  await removeStudentScreenFrame(req.params.trainingId, req.user!.id);
  return res.json({ ok: true });
});

router.get('/:trainingId/screens', async (req: Request, res: Response) => {
  const screens = (await getActiveClassroomScreens(req.params.trainingId)).filter((frame) => res.locals.canManageClassroom || frame.userId === req.user!.id);
  const recordings = await getClassroomRecordings(req.params.trainingId);
  return res.json({ screens, recordings, canManage: res.locals.canManageClassroom });
});

router.post('/:trainingId/recording-complete', async (req: Request, res: Response) => {
  const { recordingUrl } = req.body as { recordingUrl?: string };
  const validated = z.string().url().refine((url) => url.startsWith('https://')).safeParse(recordingUrl);
  if (!validated.success) return res.status(400).json({ message: 'A persistent HTTPS recording URL is required' });

  const record = await finalizeRecordingAndNotifyStudents({
    trainingId: req.params.trainingId,
    recordingUrl: validated.data,
    recordedBy: req.user!.email,
  });
  return res.json({ record });
});

// ============================================================
// ROOM INFO — what the classroom page needs to render its header: the
// training, the meeting link (always for trainers/admins, time-gated for
// students exactly like GET /live-trainings/mine) and the heartbeat period.
// ============================================================
router.get('/:trainingId/info', async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findUnique({
    where: { id: req.params.trainingId },
    select: { id: true, title: true, titleEn: true, format: true, scheduledAt: true, startDate: true, endDate: true, meetingUrl: true, classroomUrl: true },
  });
  if (!training) return res.status(404).json({ message: 'Training not found.' });
  const canManage = !!res.locals.canManageClassroom;
  const linkOpen = canManage || isMeetingLinkVisible(training);
  res.json({ data: {
    id: training.id, title: training.title, titleEn: training.titleEn, format: training.format,
    scheduledAt: training.scheduledAt, startDate: training.startDate, endDate: training.endDate,
    meetingUrl: linkOpen ? training.meetingUrl : null,
    classroomUrl: linkOpen ? training.classroomUrl : null,
    hasMeetingUrl: !!training.meetingUrl,
    canManage, isAssignedTrainer: !!res.locals.isAssignedTrainer,
    presenceHeartbeatSeconds: PRESENCE_HEARTBEAT_SECONDS,
  } });
});

// ============================================================
// CHAT
// ============================================================
router.get('/:trainingId/messages', async (req: Request, res: Response) => {
  const after = typeof req.query.after === 'string' ? new Date(req.query.after) : undefined;
  const messages = await listClassroomMessages(req.params.trainingId, after && Number.isFinite(after.getTime()) ? after : undefined);
  res.json({ data: messages });
});

router.post('/:trainingId/messages', async (req: Request, res: Response) => {
  const parsed = z.object({ body: z.string() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'EMPTY', message: 'Message is empty.' });
  try {
    const message = await postClassroomMessage(req.params.trainingId, req.user!.id, parsed.data.body);
    res.status(201).json({ data: message });
  } catch (err) {
    if (err instanceof ClassroomChatError) return res.status(err.status).json({ code: err.code, message: err.message });
    throw err;
  }
});

// Trainers/admins can hide a message from everyone.
router.delete('/:trainingId/messages/:messageId', async (req: Request, res: Response) => {
  if (!res.locals.canManageClassroom) return res.status(403).json({ message: 'Only the trainer can remove messages.' });
  const hidden = await hideClassroomMessage(req.params.trainingId, req.params.messageId);
  if (!hidden) return res.status(404).json({ message: 'Message not found.' });
  res.status(204).send();
});

// ============================================================
// PRESENCE HEARTBEAT — automatic attendance for enrolled students. Trainers
// and admins are not counted as attendees.
// ============================================================
router.post('/:trainingId/presence', async (req: Request, res: Response) => {
  if (res.locals.canManageClassroom) return res.json({ data: { counted: false } });
  const row = await recordClassroomPresence(req.params.trainingId, req.user!.id);
  res.json({ data: { counted: true, minutesPresent: row.minutesPresent } });
});

export default router;
