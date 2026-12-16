/**
 * Learner: pick the narrator voice of an AI video lesson. GET tells whether the video in that voice is ready (and returns it) or being made;
 * POST starts voicing the stored lesson plan in that voice (once per lesson + language + voice, then it is stored and served like the main video).
 * Voice ids are checked against the allowlist in services/ai/geminiTtsVoices.ts before they reach a job, the model or a storage name.
 * Rendering: services/videoTutorials/lessonInteractive.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { authenticate, requireNotBannedOrDeleted } from '../../middleware/auth';
import { narrationVoiceSchema } from '../../services/ai/geminiTtsVoices';
import { isGeminiTtsConfigured } from '../../services/ai/geminiTtsService';
import { TUTORIAL_LANGUAGES } from '../../services/videoTutorials/plan';
import { getLessonVoiceJob, lessonVoiceVideo, startLessonVoice } from '../../services/videoTutorials/lessonInteractive';
import { checkCourseAccess } from './shared';

const router = Router();

const voiceRequestSchema = z.object({ language: z.enum(TUTORIAL_LANGUAGES), voice: narrationVoiceSchema.default('Aoede') });

async function lessonForLearner(req: Request, res: Response) {
  const lesson = await prisma.lesson.findUnique({ where: { id: req.params.lessonId }, select: { id: true, generatedContent: true, section: { select: { courseId: true } } } });
  if (!lesson) { res.status(404).json({ message: 'Lesson not found.' }); return null; }
  const { allowed } = await checkCourseAccess(req.user!.id, lesson.section.courseId);
  if (!allowed) { res.status(403).json({ message: 'You are not enrolled in this course.' }); return null; }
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
  res.json({ data: { status: job?.status ?? 'none', done: job?.done ?? 0, total: job?.total ?? 0, error: job?.status === 'failed' ? job.error : undefined } });
});

router.post('/lessons/:lessonId/narration-voice', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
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
