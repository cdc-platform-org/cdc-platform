/**
 * Trainer tools for running a cohort end to end. Mounted inside
 * routes/trainerWorkspace.ts after requireTrainer (so under `/api/trainer`),
 * and every route checks requireAssignedTraining first: a trainer only ever
 * reaches trainings they are assigned to.
 *
 *   POST   /live-trainings/:id/guides/days               add a Daily Guide day
 *   DELETE /live-trainings/:id/guides/days/:dayId        remove an unused draft day
 *   GET    /live-trainings/:id/exam-sessions             final exams + results
 *   POST   /live-trainings/:id/exam-sessions             generate a final exam (AI)
 *   GET    /live-trainings/:id/exam-sessions/:sessionId  questions + submissions
 *   PATCH  /live-trainings/:id/exam-sessions/:sessionId  open/close, show results
 *   DELETE /live-trainings/:id/exam-sessions/:sessionId  only before anyone sat it
 *   POST   /live-trainings/:id/enrollments/:enrollmentId/complete
 *   POST   /live-trainings/:id/complete-all
 *   GET    /live-trainings/:id/attendance                per-day attendance grid
 *   PUT    /live-trainings/:id/attendance                mark one student/day by hand
 *
 * Completion issues the certificate (services/learning/
 * liveTrainingCompletionService.ts) — the same path the admin panel uses.
 */
import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAssignedTraining, TrainerAccessError } from '../services/learning/trainerAuthService';
import { trainingDaySchema, calendarDate } from '../schemas/trainingGuideSchemas';
import { createExamSessionSchema, updateExamSessionSchema } from '../schemas/examProctoringSchemas';
import { generateExamQuestions, ExamProctoringAiError, isExamProctoringConfigured } from '../services/exams/examProctoringService';
import { completeLiveTrainingEnrollment } from '../services/learning/liveTrainingCompletionService';
import { logAdminAction } from '../services/account/auditLogService';

const router = Router();

// AI exam generation costs money; a cohort rarely needs more than a couple
// of final exams (plus a retake).
export const MAX_EXAMS_PER_TRAINING = 10;

async function assigned(req: Request, res: Response): Promise<boolean> {
  try {
    await requireAssignedTraining(req.trainerProfileId!, req.params.id);
    return true;
  } catch (err) {
    if (err instanceof TrainerAccessError) {
      res.status(err.status).json({ message: err.message });
      return false;
    }
    throw err;
  }
}

// ============================================================
// DAILY GUIDE DAYS
// ============================================================
router.post('/live-trainings/:id/guides/days', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const trainingId = req.params.id;
  const day = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM live_trainings WHERE id = ${trainingId} FOR UPDATE`;
    const last = await tx.trainingDay.findFirst({ where: { liveTrainingId: trainingId }, orderBy: { dayNumber: 'desc' }, select: { dayNumber: true } });
    // The trainer never picks a number: a new day is always appended.
    const result = trainingDaySchema.safeParse({ sections: [], ...req.body, dayNumber: (last?.dayNumber ?? 0) + 1 });
    if (!result.success) return { errors: result.error.errors };
    // Attendance/feedback Google Form links stay admin-only.
    const { attendanceFormUrl: _a, feedbackFormUrl: _f, ...data } = result.data;
    return tx.trainingDay.create({ data: { ...data, liveTrainingId: trainingId, sections: data.sections as Prisma.InputJsonValue } });
  });
  if ('errors' in day) return res.status(400).json({ errors: day.errors });
  await logAdminAction({ action: 'TRAINING_GUIDE_DAY_CREATED_BY_TRAINER', targetType: 'TRAINING_GUIDE', targetId: trainingId, performedById: req.user!.id });
  res.status(201).json({ data: day });
});

router.delete('/live-trainings/:id/guides/days/:dayId', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const day = await prisma.trainingDay.findFirst({ where: { id: req.params.dayId, liveTrainingId: req.params.id } });
  if (!day) return res.status(404).json({ message: 'Guide not found.' });
  const progress = await prisma.trainingDayProgress.count({ where: { dayId: day.id } });
  if (day.published || progress > 0) {
    return res.status(409).json({ code: 'DAY_IN_USE', message: 'Only an unpublished day that no student has started can be removed.' });
  }
  await prisma.trainingDay.delete({ where: { id: day.id } });
  res.status(204).send();
});

// ============================================================
// FINAL EXAM — same AI generator and candidate link (/exam/:token) as the
// admin panel's exam sessions. businessId = the trainer who generated it.
// ============================================================
const submissionSummary = {
  id: true, candidateName: true, candidateEmail: true, status: true, totalScore: true, mcqScore: true, practicalScore: true,
  integrityScore: true, proctoringViolations: true, startedAt: true, completedAt: true,
} as const;

router.get('/live-trainings/:id/exam-sessions', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const sessions = await prisma.examSession.findMany({
    where: { liveTrainingId: req.params.id },
    select: {
      id: true, title: true, topic: true, status: true, mcqCount: true, durationMinutes: true, showResultsToCandidate: true,
      candidateToken: true, createdAt: true, _count: { select: { submissions: true, questions: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ data: sessions });
});

router.post('/live-trainings/:id/exam-sessions', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  if (!isExamProctoringConfigured()) return res.status(501).json({ message: 'AI exam generation is not configured on this server.' });
  const result = createExamSessionSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.errors });
  const existing = await prisma.examSession.count({ where: { liveTrainingId: req.params.id } });
  if (existing >= MAX_EXAMS_PER_TRAINING) {
    return res.status(409).json({ code: 'EXAM_LIMIT', message: `A training can have at most ${MAX_EXAMS_PER_TRAINING} exams. Delete an unused one first.` });
  }

  let generated;
  try {
    generated = await generateExamQuestions({
      topic: result.data.topic,
      mcqCount: result.data.mcqCount,
      rawContent: result.data.rawContent,
      includeCodeQuestion: result.data.includeCodeQuestion,
      includePracticalQuestion: result.data.includePracticalQuestion,
    });
  } catch (err) {
    const message = err instanceof ExamProctoringAiError ? err.message : 'Failed to generate exam questions.';
    const status = err instanceof ExamProctoringAiError ? err.status : 502;
    return res.status(status).json({ message });
  }

  const session = await prisma.examSession.create({
    data: {
      businessId: req.user!.id,
      liveTrainingId: req.params.id,
      title: result.data.title,
      description: result.data.description ?? null,
      topic: result.data.topic,
      rawContent: result.data.rawContent ?? null,
      mcqCount: result.data.mcqCount,
      durationMinutes: result.data.durationMinutes,
      showResultsToCandidate: result.data.showResultsToCandidate,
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
    select: { id: true, title: true, status: true, candidateToken: true, mcqCount: true, durationMinutes: true, createdAt: true },
  });
  await logAdminAction({
    action: 'liveTraining.examSession.create.byTrainer', targetType: 'ExamSession', targetId: session.id,
    performedById: req.user!.id, metadata: { liveTrainingId: req.params.id, title: session.title },
  });
  res.status(201).json({ data: session });
});

async function loadSession(req: Request, res: Response) {
  const session = await prisma.examSession.findUnique({ where: { id: req.params.sessionId } });
  if (!session || session.liveTrainingId !== req.params.id) {
    res.status(404).json({ message: 'Exam session not found.' });
    return null;
  }
  return session;
}

router.get('/live-trainings/:id/exam-sessions/:sessionId', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const session = await loadSession(req, res);
  if (!session) return;
  const [questions, submissions] = await Promise.all([
    prisma.examQuestion.findMany({
      where: { examSessionId: session.id }, orderBy: { order: 'asc' },
      select: { id: true, order: true, type: true, question: true, options: true, correctAnswer: true, explanation: true },
    }),
    prisma.examSubmission.findMany({ where: { examSessionId: session.id }, select: submissionSummary, orderBy: { startedAt: 'desc' } }),
  ]);
  const { rawContent: _raw, ...rest } = session;
  res.json({ data: { ...rest, questions, submissions } });
});

router.patch('/live-trainings/:id/exam-sessions/:sessionId', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const session = await loadSession(req, res);
  if (!session) return;
  const result = updateExamSessionSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.errors });
  const updated = await prisma.examSession.update({
    where: { id: session.id }, data: result.data,
    select: { id: true, status: true, showResultsToCandidate: true },
  });
  res.json({ data: updated });
});

router.delete('/live-trainings/:id/exam-sessions/:sessionId', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const session = await loadSession(req, res);
  if (!session) return;
  // Results are evidence for completion/certificates: once anyone has sat
  // the exam, close it instead.
  if (await prisma.examSubmission.count({ where: { examSessionId: session.id } })) {
    return res.status(409).json({ code: 'EXAM_HAS_SUBMISSIONS', message: 'Students already took this exam. Close it instead of deleting it.' });
  }
  await prisma.examSession.delete({ where: { id: session.id } });
  res.status(204).send();
});

// ============================================================
// COMPLETION (+ automatic certificate)
// ============================================================
router.post('/live-trainings/:id/enrollments/:enrollmentId/complete', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const [enrollment, training] = await Promise.all([
    prisma.liveTrainingEnrollment.findUnique({ where: { id: req.params.enrollmentId } }),
    prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { title: true } }),
  ]);
  if (!enrollment || enrollment.liveTrainingId !== req.params.id || !training) return res.status(404).json({ message: 'Enrollment not found.' });
  if (enrollment.status === 'COMPLETED') return res.status(400).json({ code: 'ALREADY_COMPLETED', message: 'This student is already marked as completed.' });
  if (enrollment.status === 'CANCELLED') return res.status(400).json({ code: 'CANCELLED', message: 'A cancelled enrollment cannot be completed.' });
  const updated = await completeLiveTrainingEnrollment(enrollment, training.title, req.user!.id, 'trainer');
  res.json({ data: updated });
});

router.post('/live-trainings/:id/complete-all', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const parsed = z.object({ enrollmentIds: z.array(z.string().uuid()).max(1000).optional() }).safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const training = await prisma.liveTraining.findUnique({ where: { id: req.params.id }, select: { title: true } });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });
  const active = await prisma.liveTrainingEnrollment.findMany({
    where: { liveTrainingId: req.params.id, status: 'ACTIVE', ...(parsed.data.enrollmentIds ? { id: { in: parsed.data.enrollmentIds } } : {}) },
  });
  let certificates = 0;
  for (const enrollment of active) {
    const done = await completeLiveTrainingEnrollment(enrollment, training.title, req.user!.id, 'trainer');
    if (done.certificateCode) certificates++;
  }
  res.json({ data: { completedCount: active.length, certificateCount: certificates } });
});

// ============================================================
// ATTENDANCE
// ============================================================
function ymd(date: Date) {
  return date.toISOString().slice(0, 10);
}

router.get('/live-trainings/:id/attendance', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const [enrollments, rows] = await Promise.all([
    prisma.liveTrainingEnrollment.findMany({
      where: { liveTrainingId: req.params.id, status: { not: 'CANCELLED' } },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { enrolledAt: 'asc' },
    }),
    prisma.liveClassroomAttendance.findMany({ where: { trainingId: req.params.id }, orderBy: { sessionDate: 'asc' } }),
  ]);
  const dates = [...new Set(rows.map((row) => ymd(row.sessionDate)))].sort();
  const byUser = new Map<string, Record<string, { present: boolean; minutes: number; manual: boolean }>>();
  for (const row of rows) {
    const days = byUser.get(row.userId) ?? {};
    days[ymd(row.sessionDate)] = { present: row.present, minutes: row.minutesPresent, manual: row.markedByTrainer };
    byUser.set(row.userId, days);
  }
  res.json({ data: {
    dates,
    students: enrollments.map((e) => {
      const days = byUser.get(e.userId) ?? {};
      const values = Object.values(days);
      return {
        userId: e.userId, enrollmentId: e.id, name: e.user.name, email: e.user.email, status: e.status, days,
        daysPresent: values.filter((d) => d.present).length,
        totalMinutes: values.reduce((sum, d) => sum + (d.present ? d.minutes : 0), 0),
      };
    }),
  } });
});

router.put('/live-trainings/:id/attendance', async (req: Request, res: Response) => {
  if (!(await assigned(req, res))) return;
  const parsed = z.object({ userId: z.string().uuid(), date: calendarDate, present: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ errors: parsed.error.errors });
  const enrollment = await prisma.liveTrainingEnrollment.findFirst({ where: { liveTrainingId: req.params.id, userId: parsed.data.userId, status: { not: 'CANCELLED' } } });
  if (!enrollment) return res.status(404).json({ message: 'This person is not enrolled in the training.' });
  const sessionDate = new Date(`${parsed.data.date}T00:00:00.000Z`);
  const row = await prisma.liveClassroomAttendance.upsert({
    where: { trainingId_userId_sessionDate: { trainingId: req.params.id, userId: parsed.data.userId, sessionDate } },
    create: { trainingId: req.params.id, userId: parsed.data.userId, sessionDate, present: parsed.data.present, markedByTrainer: true },
    update: { present: parsed.data.present, markedByTrainer: true },
  });
  res.json({ data: { date: parsed.data.date, present: row.present, minutes: row.minutesPresent, manual: row.markedByTrainer } });
});

export default router;
