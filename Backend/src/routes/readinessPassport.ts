/**
 * @fileoverview HTTP routes for 4-Pillar Pre-Exam Readiness Dossiers & Digital Skill Passports.
 * Delegates all business logic to `readinessScoringService` and `digitalPassportService`.
 *
 * Privacy: `GET /passport/public/:code` is anonymous, so it is rate limited, read-only
 * and returns only the small public view (see digitalPassportService). Student-facing
 * readiness routes hide who graded (e-mail / user id) via `toStudentReadinessView`.
 */

import { Router, Request, Response } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { authenticate, requireAdminRole, requireNotBannedOrDeleted } from '../middleware/auth';
import { requireCourseAccess, checkCourseAccess } from './courses/shared';
import { prisma } from '../lib/prisma';
import { rateLimit } from '../middleware/rateLimit';
import {
  getOrSyncCourseReadiness,
  evaluateSubmissionWithAi,
  recordAttendanceCheckpoint,
  recordLecturerEvaluation,
  facultyDisplayName,
  toStudentReadinessView,
} from '../services/readinessScoringService';
import {
  buildPassportCode,
  getStudentDigitalPassport,
  getPublicDigitalPassportByCode,
} from '../services/digitalPassportService';
import { resolveStudentWorkspaceAccess } from '../services/workspaceAccessService';
import { listCourseStudentsForGrading, listGradableCourses } from '../services/learning/lecturerGrading';
import { logAdminAction } from '../services/account/auditLogService';

const router = Router();
const evaluationLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 6, keyGenerator: (req) => req.user!.id });
// Anonymous endpoint: a recruiter opens a passport link a handful of times, so 30/min/IP is
// generous for people and still stops anyone probing codes in bulk.
const publicPassportLimit = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'Too many passport lookups. Please try again shortly.' });

const graders = requireAdminRole('SUPER_ADMIN', 'MANAGER');

// The admin grading screen (/admin/lecturer-grading).
router.get('/readiness/admin/courses', authenticate, graders, async (_req: Request, res: Response) => {
  return res.json({ data: await listGradableCourses() });
});

router.get('/readiness/admin/courses/:courseId/students', authenticate, graders, async (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : undefined;
  return res.json({ data: await listCourseStudentsForGrading(req.params.courseId, { search, page: Number(req.query.page) || 1 }) });
});

router.get('/readiness/my/summary', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const enrollments = await prisma.courseEnrollment.findMany({ where: { userId: req.user!.id }, select: { courseId: true } });
  const records = await Promise.all(enrollments.map((e) => getOrSyncCourseReadiness(req.user!.id, e.courseId)));
  return res.json({ records: records.filter(Boolean).map((r) => toStudentReadinessView(r)), threshold: 90 });
});

router.get('/readiness/:courseId', authenticate, requireCourseAccess, async (req: Request, res: Response) => {
  const result = await getOrSyncCourseReadiness(req.user!.id, req.params.courseId);
  if (!result) return res.status(404).json({ message: 'Course not found' });
  return res.json(toStudentReadinessView(result));
});

router.post('/readiness/:courseId/ai-evaluate', authenticate, requireCourseAccess, evaluationLimit, async (req: Request, res: Response) => {
  try {
    const result = await evaluateSubmissionWithAi({ userId: req.user!.id, courseId: req.params.courseId });
    if (!result) return res.status(404).json({ message: 'Course not found' });
    return res.json(toStudentReadinessView(result));
  } catch (error) {
    console.error('[readiness] AI evaluation failed:', error instanceof Error ? error.message : 'Unknown error');
    return res.status(502).json({ message: 'AI evaluation is unavailable. Please try again.' });
  }
});

router.post('/readiness/:courseId/attendance-ping', authenticate, requireCourseAccess, async (req: Request, res: Response) => {
  const result = await recordAttendanceCheckpoint(
    req.user!.id,
    req.params.courseId,
    Boolean(req.body?.checkpointPassed)
  );
  return res.json(toStudentReadinessView(result));
});

router.post('/readiness/:courseId/lecturer-grade', authenticate, graders, async (req: Request, res: Response) => {
  const { studentId, lecturerScore, lecturerNote } = req.body as {
    studentId?: string;
    lecturerScore?: number;
    lecturerNote?: string;
  };
  if (typeof studentId !== 'string' || !studentId || typeof lecturerScore !== 'number' || !Number.isFinite(lecturerScore) || lecturerScore < 0 || lecturerScore > 100 || (lecturerNote != null && (typeof lecturerNote !== 'string' || lecturerNote.length > 2000))) {
    return res.status(400).json({ message: 'studentId and lecturerScore are required' });
  }
  const access = await checkCourseAccess(studentId, req.params.courseId);
  if (!access.allowed) return res.status(403).json({ message: 'Student is not enrolled in this course.' });
  // Stored on the record and shown to the student as "mentor/lecturer": use the grader's display name,
  // never their e-mail address.
  const grader = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
  const result = await recordLecturerEvaluation({
    studentId,
    courseId: req.params.courseId,
    lecturerScore,
    lecturerNote,
    lecturerName: facultyDisplayName(grader?.name),
    lecturerEvaluatedById: req.user!.id,
  });
  if (!result) return res.status(404).json({ message: 'Course not found' });
  // A grade decides who may sit the certificate exam, so every change is traceable.
  await logAdminAction({ action: 'readiness.lecturerGrade', targetType: 'CourseReadinessRecord', targetId: result.record.id, performedById: req.user!.id, metadata: { studentId, courseId: req.params.courseId, lecturerScore: result.record.lecturerScore } });
  return res.json(result);
});

router.get('/passport/me', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const payload = await getStudentDigitalPassport(req.user!.id);
  if (!payload) return res.status(404).json({ message: 'Student not found' });
  return res.json(payload);
});

// QR image for the student's own passport link, drawn here instead of by a third-party QR service:
// the link is now a secret, so it must not be sent to anyone else to get a picture of it.
router.get('/passport/me/qr', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const query = z.object({ url: z.string().url().max(500) }).safeParse(req.query);
  // Only the caller's own passport link is ever rendered, never an arbitrary URL.
  const ownPath = `/passport/${buildPassportCode(req.user!.id)}`;
  const url = query.success ? new URL(query.data.url) : null;
  if (!query.success || !url || !['http:', 'https:'].includes(url.protocol) || !url.pathname.endsWith(ownPath)) {
    return res.status(400).json({ message: 'url must be your own passport link.' });
  }
  const svg = await QRCode.toString(query.data.url, { type: 'svg', margin: 1, width: 220, color: { dark: '#38bdf8', light: '#0f172a' } });
  res.setHeader('Cache-Control', 'private, no-store');
  return res.json({ svg });
});

router.get('/passport/public/:code', publicPassportLimit, async (req: Request, res: Response) => {
  const payload = await getPublicDigitalPassportByCode(req.params.code);
  if (!payload) return res.status(404).json({ message: 'Digital Passport not found' });
  // Personal data behind a bearer-style link: keep shared caches from storing it.
  res.setHeader('Cache-Control', 'no-store');
  return res.json(payload);
});

router.get('/workspace-access', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const access = await resolveStudentWorkspaceAccess(req.user!.id);
  return res.json(access);
});

export default router;
