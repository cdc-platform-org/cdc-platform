/**
 * Admin: queue AI lesson generation (video, slides, audio drill, quiz, typed assignments) for one lesson, a section or a
 * course, and read its progress. Work runs in services/learning/lessonGenerationJobs.ts.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { LessonFormat, courseGenerateSchema, lessonGenerateSchema } from '../../schemas/lessonGenerationSchemas';
import { isBunnyConfigured } from '../../services/integrations/bunnyStreamService';
import { narrationVoiceSchema } from '../../services/ai/geminiTtsVoices';
import { TUTORIAL_LANGUAGES, TutorialLanguage, isTutorialLanguage } from '../../services/videoTutorials/plan';
import { getLessonVideoJob, getLessonVoiceJob, lessonVideoStatus, listLessonVideoJobs, startLessonVideoLesson, startLessonVoice } from '../../services/videoTutorials/lessonInteractive';
import { REVOICE_MAX_PER_REQUEST, RevoiceCandidate, planRevoice } from '../../services/videoTutorials/revoicePlan';
import { isGeminiTtsConfigured } from '../../services/ai/geminiTtsService';
import { z } from 'zod';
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

// "Generate AI video lesson": slides + 48 kHz voice-over + AIA quiz checkpoints from the lesson text, in any of the nine languages.
// Played by InteractiveVideoPlayer on /learn (services/videoTutorials/lessonInteractive.ts). Needs no Bunny Stream: the MP4 is stored as a file.
router.post('/lessons/:lessonId/ai-video-lesson', ...admin, async (req: Request, res: Response) => {
  const language = req.body?.language;
  if (!isTutorialLanguage(language)) return res.status(400).json({ message: 'Unsupported language.' });
  // Narrator voice: optional, an allowlisted Gemini TTS voice id (default Aoede).
  const voice = narrationVoiceSchema.default('Aoede').safeParse(req.body?.voice);
  if (!voice.success) return res.status(400).json({ message: 'Unsupported voice.' });
  const lesson = await prisma.lesson.findUnique({ where: { id: req.params.lessonId }, select: { id: true } });
  if (!lesson) return res.status(404).json({ message: 'Lesson not found.' });
  const { job, alreadyRunning } = startLessonVideoLesson(lesson.id, language, voice.data);
  if (alreadyRunning) return res.status(409).json({ message: 'A video lesson is already being created for this lesson.', data: job });
  return res.status(202).json({ message: 'Video lesson started.', data: job });
});

router.get('/lessons/:lessonId/ai-video-lesson', ...admin, (req: Request, res: Response) => {
  res.json({ data: getLessonVideoJob(req.params.lessonId) });
});

// Re-voice the AI video lessons of a course in a Gemini TTS voice (default Aoede): videos with a stored plan are voiced again, old ones without
// a plan are drafted again under the 15-20 minute rules. At most REVOICE_MAX_PER_REQUEST jobs start per click, and none when the server's queue is
// full, so the admin repeats the click until `remaining` is 0. Nothing is generated twice: a video already in that voice is skipped.
const revoiceSchema = z.object({
  voice: narrationVoiceSchema.default('Aoede'),
  languages: z.array(z.enum(TUTORIAL_LANGUAGES)).max(9).optional(),
  lessonIds: z.array(z.string().max(64)).max(200).optional(),
  limit: z.number().int().min(1).max(REVOICE_MAX_PER_REQUEST).optional(),
});

async function courseVideoCandidates(courseId: string, only?: { lessonIds?: string[]; languages?: string[] }): Promise<RevoiceCandidate[]> {
  const lessons = await prisma.lesson.findMany({
    where: { section: { courseId }, ...(only?.lessonIds ? { id: { in: only.lessonIds } } : {}) },
    select: { id: true, title: true, generatedContent: true, order: true, section: { select: { order: true } } },
    orderBy: [{ section: { order: 'asc' } }, { order: 'asc' }],
  });
  return lessons.flatMap((l) =>
    Object.entries(lessonVideoStatus(l))
      .filter(([language]) => !only?.languages || only.languages.includes(language))
      .map(([language, video]) => ({ lessonId: l.id, title: l.title, language: language as TutorialLanguage, video: { voice: video!.voice, hasPlan: video!.hasPlan, voices: video!.voices } })));
}

router.get('/:courseId/ai-video-status', ...admin, async (req: Request, res: Response) => {
  const candidates = await courseVideoCandidates(req.params.courseId);
  const ids = new Set(candidates.map((c) => c.lessonId));
  res.json({ data: { videos: candidates, running: listLessonVideoJobs(ids).map((j) => ({ lessonId: j.lessonId, language: j.language, voice: j.voice, addVoice: j.addVoice, done: j.done, total: j.total })), maxPerRequest: REVOICE_MAX_PER_REQUEST } });
});

async function revoiceHandler(courseId: string, lessonIds: string[] | undefined, req: Request, res: Response) {
  const body = revoiceSchema.safeParse({ ...(req.body ?? {}), ...(lessonIds ? { lessonIds } : {}) });
  if (!body.success) return res.status(400).json({ message: 'Unsupported voice, language or limit.' });
  if (!isGeminiTtsConfigured()) return res.status(501).json({ message: 'Gemini TTS is not configured on the server (GEMINI_API_KEY).' });
  const candidates = await courseVideoCandidates(courseId, body.data);
  const plan = planRevoice(candidates, body.data.voice, {
    limit: body.data.limit,
    activeJobs: listLessonVideoJobs().length,
    busy: (c, kind) => (kind === 'addVoice' ? getLessonVoiceJob(c.lessonId, c.language, body.data.voice) : getLessonVideoJob(c.lessonId))?.status === 'running',
  });
  const started = plan.actions.filter((a) => (a.kind === 'addVoice' ? startLessonVoice(a.lessonId, a.language, body.data.voice) : startLessonVideoLesson(a.lessonId, a.language, body.data.voice)).alreadyRunning === false);
  return res.status(started.length ? 202 : 200).json({ data: { started, skipped: plan.skipped, remaining: plan.remaining + (plan.actions.length - started.length), limit: plan.limit, voice: body.data.voice } });
}

router.post('/:courseId/ai-video-revoice', ...admin, (req: Request, res: Response) => revoiceHandler(req.params.courseId, undefined, req, res));

// The same for one lesson (the "re-voice" button on a lesson row): the course is found from the lesson, never taken from the client.
router.post('/lessons/:lessonId/ai-video-revoice', ...admin, async (req: Request, res: Response) => {
  const lesson = await prisma.lesson.findUnique({ where: { id: req.params.lessonId }, select: { id: true, section: { select: { courseId: true } } } });
  if (!lesson) return res.status(404).json({ message: 'Lesson not found.' });
  return revoiceHandler(lesson.section.courseId, [lesson.id], req, res);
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
