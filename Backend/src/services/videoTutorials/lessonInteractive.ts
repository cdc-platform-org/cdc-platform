/**
 * "Video lesson with AIA quiz checkpoints" for one course lesson, in one of the nine languages: drafts a full lesson (slides + voice-over + the quiz
 * checkpoints, block by block: lessonDraft.ts) from the lesson's own title and notes, renders them with the same renderer as the tool walkthroughs
 * (render.ts: 48 kHz Azure Neural voice, burned-in subtitles), stores the MP4 and puts the result at Lesson.generatedContent.interactive[language]
 * (JSON, no migration). The learner page plays it with InteractiveVideoPlayer (seek-lock, review round, onComplete -> lesson done).
 * Tool/product walkthroughs have NO quiz; this file is the LMS-only path. Lesson text is admin/instructor content, sent to the model as quoted DATA.
 * One render at a time on the server (ffmpeg); job state is in memory like videoTutorials/jobs.ts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { uploadImage } from '../integrations/imageStorage';
import { TutorialCheckpoint, TutorialLanguage, withTimestamps } from './plan';
import { DEFAULT_PRACTICE_MINUTES, draftFullLessonPlan } from './lessonDraft';
import { renderTutorialVideo } from './render';

export interface InteractiveVideo { mp4Url: string; coverUrl?: string; seconds: number; checkpoints: TutorialCheckpoint[]; renderedAt: string }
export type LessonJobStatus = 'running' | 'done' | 'failed';
export interface LessonVideoJob { lessonId: string; language: TutorialLanguage; status: LessonJobStatus; done: number; total: number; error?: string; startedAt: string }

const jobs = new Map<string, LessonVideoJob>();
let queue: Promise<void> = Promise.resolve();

export const getLessonVideoJob = (lessonId: string) => jobs.get(lessonId) ?? null;

/** What the learner page needs per language: the video and its (timed) checkpoints. */
export function lessonInteractiveVideos(lesson: { generatedContent?: unknown }): Partial<Record<TutorialLanguage, InteractiveVideo>> {
  const content = lesson.generatedContent;
  const map = content && typeof content === 'object' && !Array.isArray(content) ? (content as { interactive?: unknown }).interactive : null;
  return map && typeof map === 'object' ? (map as Partial<Record<TutorialLanguage, InteractiveVideo>>) : {};
}

const clip = (s: string | null | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

async function run(job: LessonVideoJob): Promise<void> {
  const out = path.join(os.tmpdir(), `cdc-lesson-iv-${job.lessonId}-${job.language}.mp4`);
  const cover = out.replace(/\.mp4$/, '-cover.png');
  try {
    const lesson = await prisma.lesson.findUnique({
      where: { id: job.lessonId },
      select: { title: true, titleEn: true, assignmentPrompt: true, assignmentPromptEn: true, conspectusKa: true, conspectusEn: true, section: { select: { title: true, titleEn: true, course: { select: { title: true, titleEn: true } } } } },
    });
    if (!lesson) throw new Error('Lesson not found.');
    const ka = job.language === 'ka';
    const plan = await draftFullLessonPlan({
      course: clip(ka ? lesson.section.course.title : lesson.section.course.titleEn || lesson.section.course.title, 160),
      section: clip(ka ? lesson.section.title : lesson.section.titleEn || lesson.section.title, 160),
      title: clip(ka ? lesson.title : lesson.titleEn || lesson.title, 160),
      notes: clip(lesson.conspectusKa || lesson.conspectusEn, 3500),
      assignment: clip(lesson.assignmentPrompt || lesson.assignmentPromptEn, 600),
    }, job.language, lesson.assignmentPrompt || lesson.assignmentPromptEn ? DEFAULT_PRACTICE_MINUTES : 0);
    const { seconds, timings } = await renderTutorialVideo({
      plan, language: job.language, music: null, outMp4: out, outCover: cover,
      onProgress: (done, total) => { job.done = done; job.total = total; },
    });
    const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const mp4Url = await uploadImage({ buffer: await fs.promises.readFile(out), mimetype: 'video/mp4', folderName: 'lesson-videos', filename: `lesson-${job.language}-${stamp}.mp4` });
    const coverUrl = await uploadImage({ buffer: await fs.promises.readFile(cover), mimetype: 'image/png', folderName: 'lesson-videos', filename: `cover-${job.language}-${stamp}.png` });
    const video: InteractiveVideo = { mp4Url, coverUrl, seconds, checkpoints: withTimestamps(plan.checkpoints, timings), renderedAt: new Date().toISOString() };
    // Read again: the render took minutes and other generation may have saved to generatedContent meanwhile.
    const fresh = await prisma.lesson.findUniqueOrThrow({ where: { id: job.lessonId }, select: { generatedContent: true } });
    const content = fresh.generatedContent && typeof fresh.generatedContent === 'object' && !Array.isArray(fresh.generatedContent) ? (fresh.generatedContent as Record<string, unknown>) : {};
    const interactive = { ...lessonInteractiveVideos({ generatedContent: content }), [job.language]: video };
    await prisma.lesson.update({ where: { id: job.lessonId }, data: { generatedContent: { ...content, interactive } as unknown as Prisma.InputJsonValue } });
    job.status = 'done';
  } catch (err) {
    job.status = 'failed';
    job.error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    console.error(`[lessonInteractive] ${job.lessonId} ${job.language} failed: ${job.error}`);
  } finally {
    await fs.promises.rm(out, { force: true });
    await fs.promises.rm(cover, { force: true });
  }
}

/** Starts a render unless this lesson already has one running. */
export function startLessonVideoLesson(lessonId: string, language: TutorialLanguage): { job: LessonVideoJob; alreadyRunning: boolean } {
  const existing = jobs.get(lessonId);
  if (existing?.status === 'running') return { job: existing, alreadyRunning: true };
  const job: LessonVideoJob = { lessonId, language, status: 'running', done: 0, total: 0, startedAt: new Date().toISOString() };
  jobs.set(lessonId, job);
  queue = queue.then(() => run(job)).catch(() => undefined);
  return { job, alreadyRunning: false };
}
