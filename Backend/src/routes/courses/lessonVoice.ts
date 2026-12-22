/**
 * Learner: pick the narrator voice of an AI video lesson. GET tells whether the video in that voice is ready (and returns it) or being made;
 * POST starts voicing the stored lesson plan in that voice (once per lesson + language + voice, then it is stored and served like the main video).
 * Voice ids are checked against the allowlist in services/ai/geminiTtsVoices.ts before they reach a job, the model or a storage name.
 * Rendering: services/videoTutorials/lessonInteractive.ts.
 * Also GET /lessons/:lessonId/video-overlays: the captions and callout cards the player draws over the lesson's videos.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { rateLimit } from '../../middleware/rateLimit';
import { authenticate, requireNotBannedOrDeleted } from '../../middleware/auth';
import { narrationVoiceSchema } from '../../services/ai/geminiTtsVoices';
import { isGeminiTtsConfigured } from '../../services/ai/geminiTtsService';
import { TUTORIAL_LANGUAGES } from '../../services/videoTutorials/plan';
import { getLessonVoiceJob, lessonVoiceVideo, startLessonVoice } from '../../services/videoTutorials/lessonInteractive';
import { lessonVideoOverlays } from '../../services/videoTutorials/lessonOverlays';
import { freeLessonIds } from '../../services/learning/freeLessons';
import { checkCourseAccess } from './shared';

const router = Router();

// Every POST can start a paid TTS render (lesson x language x voice, each stored once). Without a cap one enrolled learner
// could walk the whole language x voice grid of every lesson. Per user, so a classroom behind one IP is not throttled together.
const startVoiceLimit = rateLimit({ windowMs: 30 * 60 * 1000, max: 12, message: 'Too many voice requests. Please try again later.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });

const voiceRequestSchema = z.object({ language: z.enum(TUTORIAL_LANGUAGES), voice: narrationVoiceSchema.default('Aoede') });

/** `freeToo`: the course's free lessons are open to any signed-in learner (their videos play, so their captions must too). */
async function lessonForLearner(req: Request, res: Response, freeToo = false) {
  const lesson = await prisma.lesson.findUnique({ where: { id: req.params.lessonId }, select: { id: true, generatedContent: true, section: { select: { courseId: true } } } });
  if (!lesson) { res.status(404).json({ message: 'Lesson not found.' }); return null; }
  const { allowed } = await checkCourseAccess(req.user!.id, lesson.section.courseId);
  if (!allowed && !(freeToo && (await freeLessonIds(lesson.section.courseId)).includes(lesson.id))) { res.status(403).json({ message: 'You are not enrolled in this course.' }); return null; }
  return lesson;
}

router.get('/lessons/:lessonId/narration-voice', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const q = voiceRequestSchema.safeParse(req.query);
  if (!q.success) return res.status(400).json({ message: 'Unsupported language or voice.' });
  const lesson = await lessonForLearner(req, res);
  if (!lesson) return;
  const video = lessonVoiceVideo(lesson, q.data.language, q.data.voice);
  if (video) return res.json({ data: { status: 'ready', video } });
  const job = getLessonVoiceJob(lesson.id, q.data.language, q.data.voice);
  res.json({ data: { status: job?.status ?? 'none', done: job?.done ?? 0, total: job?.total ?? 0 } });
});

router.get('/lessons/:lessonId/video-overlays', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const lesson = await lessonForLearner(req, res, true);
  if (!lesson) return;
  res.json({ data: { overlays: await lessonVideoOverlays(lesson) } });
});

router.post('/lessons/:lessonId/narration-voice', authenticate, requireNotBannedOrDeleted, startVoiceLimit, async (req: Request, res: Response) => {
  const body = voiceRequestSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ message: 'Unsupported language or voice.' });
  if (!isGeminiTtsConfigured()) return res.status(501).json({ message: 'Voice selection is not available on this server.' });
  const lesson = await lessonForLearner(req, res);
  if (!lesson) return;
  const video = lessonVoiceVideo(lesson, body.data.language, body.data.voice);
  if (video) return res.json({ data: { status: 'ready', video } });
  const { job } = startLessonVoice(lesson.id, body.data.language, body.data.voice);
  res.status(202).json({ data: { status: job.status, done: job.done, total: job.total } });
});

export default router;
