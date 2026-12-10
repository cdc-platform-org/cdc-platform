/**
 * Admin: queue AI lesson generation (video, slides, audio drill, quiz, typed assignments) for one lesson, a section or a
 * course, and read its progress. Work runs in services/learning/lessonGenerationJobs.ts.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { LessonFormat, courseGenerateSchema, lessonGenerateSchema } from '../../schemas/lessonGenerationSchemas';
import { isBunnyConfigured } from '../../services/integrations/bunnyStreamService';
import { getGenerationStatus, planCourseGeneration, resolveRequest, startGeneration } from '../../services/learning/lessonGenerationJobs';

const router = Router();
const admin = [authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER')];

const needsBunny = (formats: LessonFormat[]) => formats.includes('video') && !isBunnyConfigured();
const BUNNY_MESSAGE = 'Bunny Stream is not configured on the server.';
const BUSY_MESSAGE = 'Generation is already running for this course.';

router.post('/lessons/:lessonId/generate-video', ...admin, async (req: Request, res: Response) => {
  const body = lessonGenerateSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ errors: body.error.issues });
  const { language } = body.data;
  const { formats, assignmentTypes } = resolveRequest(body.data.formats, body.data.assignmentTypes);
  if (needsBunny(formats)) return res.status(501).json({ message: BUNNY_MESSAGE });

  const lesson = await prisma.lesson.findUnique({
    where: { id: req.params.lessonId },
    select: { id: true, title: true, section: { select: { courseId: true } } },
  });
  if (!lesson) return res.status(404).json({ message: 'Lesson not found.' });

  const result = startGeneration(lesson.section.courseId, [{ lessonId: lesson.id, title: lesson.title, formats, assignmentTypes, overwrite: true }], language);
  if (result.alreadyRunning) return res.status(409).json({ message: BUSY_MESSAGE });
  return res.status(202).json({ message: 'Generation started.', data: { ...result, language } });
});

router.post('/:courseId/generate-videos', ...admin, async (req: Request, res: Response) => {
  const body = courseGenerateSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ errors: body.error.issues });

  const course = await prisma.course.findUnique({ where: { id: req.params.courseId }, select: { id: true } });
  if (!course) return res.status(404).json({ message: 'Course not found.' });

  const items = await planCourseGeneration(course.id, body.data);
  if (needsBunny(items.flatMap((i) => i.formats))) return res.status(501).json({ message: BUNNY_MESSAGE });

  const result = startGeneration(course.id, items, body.data.language);
  return res.status(202).json({
    message: result.alreadyRunning
      ? BUSY_MESSAGE
      : result.queuedLessons === 0
        ? 'Nothing to generate: these lessons already have the chosen formats.'
        : `Started generation for ${result.queuedLessons} lesson(s).`,
    data: { ...result, language: body.data.language },
  });
});

router.get('/:courseId/generation-status', ...admin, (req: Request, res: Response) => {
  res.json({ data: getGenerationStatus(req.params.courseId) });
});

export default router;
