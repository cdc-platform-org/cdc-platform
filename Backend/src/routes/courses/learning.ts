/**
 * The /learn player: curriculum (sections + lessons) and per-lesson progress.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireNotBannedOrDeleted } from '../../middleware/auth';
import { lessonProgressUpdateSchema } from '../../schemas/courseSchemas';
import { requireCourseAccess, checkCourseAccess, lessonWithPlayback } from './shared';
import { freeLessonIds, freeQuota, pickFree, redactLockedLesson } from '../../services/learning/freeLessons';
import { signEmbedUrl } from '../../services/integrations/bunnySignedEmbed';

const router = Router();

// Curriculum for the /learn player — sections + lessons in order, with the
// current user's per-lesson completion merged in.
// A signed-in learner without access still gets the outline, but only the first free lessons (services/learning/freeLessons.ts) come with their
// content; the others are sent as a locked shell (title + length), so the video, notes and tasks never leave the server.
router.get('/:id/curriculum', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const { allowed } = await checkCourseAccess(req.user!.id, req.params.id);
  const quota = allowed ? 0 : await freeQuota(req.params.id);
  if (!allowed && quota === 0) {
    const exists = await prisma.course.findUnique({ where: { id: req.params.id }, select: { id: true } });
    return res.status(exists ? 403 : 404).json({ message: exists ? 'You are not enrolled in this course.' : 'Course not found.' });
  }
  const sections = await prisma.courseSection.findMany({
    where: { courseId: req.params.id },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
    include: {
      lessons: {
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
        include: { progress: { where: { userId: req.user!.id } } },
      },
    },
  });
  // The free lessons are the first ones of the list THIS response shows (same order as the player), never a different pair.
  const freeIds = allowed ? [] : pickFree(sections.flatMap((s) => s.lessons.map((l) => l.id)), quota);

  res.json({
    // fullAccess=false: the learner sees the free lessons only (the UI shows the enroll / pay step instead of the AI features).
    meta: { fullAccess: allowed },
    data: sections.map((section) => ({
      id: section.id,
      title: section.title,
      titleEn: section.titleEn ?? null,
      order: section.order,
      lessons: section.lessons.map((lesson) => (!allowed && !freeIds.includes(lesson.id) ? redactLockedLesson(lesson) : {
        locked: false,
        id: lesson.id,
        title: lesson.title,
        titleEn: lesson.titleEn ?? null,
        durationSeconds: lesson.durationSeconds,
        order: lesson.order,
        resources: lesson.resources.map((resource) => signEmbedUrl(resource)),
        assignmentPrompt: lesson.assignmentPrompt,
        assignmentPromptEn: lesson.assignmentPromptEn ?? null,
        completed: lesson.progress[0]?.completed ?? false,
        conspectusStatus: lesson.conspectusStatus,
        conspectusKa: lesson.conspectusKa,
        conspectusEn: lesson.conspectusEn,
        conspectusRu: lesson.conspectusRu,
        ...lessonWithPlayback(lesson),
      })),
    })),
  });
});

// The lesson's self-check (multiple choice + short open task) of a curated course: same access as the lesson itself.
// Scored in the browser; it is practice, not the certificate gate (that stays with the AI teacher's tasks).
router.get('/lessons/:lessonId/self-check', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const lesson = await prisma.lesson.findUnique({ where: { id: req.params.lessonId }, select: { id: true, section: { select: { courseId: true } } } });
  if (!lesson) return res.status(404).json({ message: 'Lesson not found.' });
  const { allowed } = await checkCourseAccess(req.user!.id, lesson.section.courseId);
  if (!allowed && !(await freeLessonIds(lesson.section.courseId)).includes(lesson.id)) {
    return res.status(403).json({ message: 'You are not enrolled in this course.' });
  }
  const aiLesson = await prisma.mentorLesson.findFirst({ where: { catalogLessonId: lesson.id }, select: { plan: true } });
  res.json({ data: (aiLesson?.plan as { selfCheck?: unknown } | null | undefined)?.selfCheck ?? null });
});

router.get('/:id/progress', authenticate, requireCourseAccess, async (req: Request, res: Response) => {
  const totalLessons = await prisma.lesson.count({ where: { section: { courseId: req.params.id } } });
  const completedLessons = await prisma.lessonProgress.count({
    where: { completed: true, userId: req.user!.id, lesson: { section: { courseId: req.params.id } } },
  });
  const percent = totalLessons === 0 ? 0 : Math.round((completedLessons / totalLessons) * 100);
  res.json({ data: { totalLessons, completedLessons, percent } });
});

router.post('/lessons/:lessonId/progress', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const result = lessonProgressUpdateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });

  const lesson = await prisma.lesson.findUnique({
    where: { id: req.params.lessonId },
    include: { section: true },
  });
  if (!lesson) return res.status(404).json({ message: 'Lesson not found.' });

  const { allowed } = await checkCourseAccess(req.user!.id, lesson.section.courseId);
  const free = allowed ? false : (await freeLessonIds(lesson.section.courseId)).includes(lesson.id);
  if (!allowed && !free) {
    return res.status(403).json({ message: 'You are not enrolled in this course.' });
  }

  // An AI-led course lesson is finished only with the AI teacher (its tasks must reach the course's pass bar - services/courseAgent/progressBridge.ts).
  // Without this check a buyer could tick every lesson here and get the certificate without any of the work. Un-ticking stays allowed.
  if (result.data.completed) {
    const aiLesson = await prisma.mentorLesson.findFirst({ where: { catalogLessonId: lesson.id }, select: { id: true } });
    if (aiLesson) return res.status(409).json({ message: 'This lesson is completed with the AI teacher: finish its tasks there.', code: 'COMPLETE_WITH_AI_TEACHER' });
  }

  const progress = await prisma.lessonProgress.upsert({
    where: { userId_lessonId: { userId: req.user!.id, lessonId: lesson.id } },
    update: { completed: result.data.completed, completedAt: result.data.completed ? new Date() : null },
    create: {
      userId: req.user!.id,
      lessonId: lesson.id,
      completed: result.data.completed,
      completedAt: result.data.completed ? new Date() : null,
    },
  });
  res.json({ data: { lessonId: progress.lessonId, completed: progress.completed } });
});

export default router;
