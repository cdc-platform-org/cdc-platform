/**
 * "Video lesson with AIA quiz checkpoints" for one course lesson, in one of the nine languages: drafts a full lesson (slides + voice-over + the quiz
 * checkpoints, block by block: lessonDraft.ts) from the lesson's own title and notes, renders them with the same renderer as the tool walkthroughs
 * (render.ts: Gemini TTS voice for Georgian, 48 kHz Azure Neural for other languages, burned-in subtitles), stores the MP4 and puts the result at Lesson.generatedContent.interactive[language]
 * (JSON, no migration); a new main video in the course's language also sets Lesson.durationSeconds to its real length (learning/lessonDuration.ts).
 * The learner page plays it with InteractiveVideoPlayer (seek-lock, review round, onComplete -> lesson done).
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
import { TutorialCheckpoint, TutorialLanguage, TutorialPlan, withTimestamps } from './plan';
import { DEFAULT_NARRATION_VOICE, NarrationVoiceId } from '../ai/geminiTtsVoices';
import { isGeminiTtsConfigured } from '../ai/geminiTtsService';
import { DEFAULT_PRACTICE_MINUTES, LessonFacts, draftFullLessonPlan } from './lessonDraft';
import { draftSourceHash, reusableDraft, withDraft, withoutDraft } from './lessonDraftStore';
import { MAX_LESSON_CAPTIONS, renderTutorialVideo } from './render';
import { videoDurationPatch } from '../learning/lessonDuration';
import { CaptionCue, TimedCallout, planCallouts, timeCallouts } from './lessonCallouts';
import { assertPlanSourcesLive, groundLesson } from '../courseRagGeneration/lessonGrounding';
import { groundingNotes } from '../courseRagGeneration/groundingPrompt';
import type { CitedDocument } from '../courseRagGeneration/sourceStatus';

/**
 * The same lesson re-voiced: every voice has its own timing, so its own checkpoints, captions and callout cards.
 * `captions` absent = an older video with the captions burned into its picture. Learners get both from lessonOverlays.ts only.
 */
export interface VoiceVideo { mp4Url: string; coverUrl?: string; seconds: number; checkpoints: TutorialCheckpoint[]; renderedAt: string; captions?: CaptionCue[]; callouts?: TimedCallout[] }
/** A video as the learner page gets it: `hasCaptions` tells the player to load its captions and cards. */
export type PublicVoiceVideo = Omit<VoiceVideo, 'captions' | 'callouts'> & { hasCaptions?: boolean };
type PublicVideo = PublicVoiceVideo & { voice?: NarrationVoiceId; voices?: Partial<Record<NarrationVoiceId, PublicVoiceVideo>>; canRevoice?: boolean };
/**
 * `voice` = the Gemini TTS voice of the main video (absent: an older video spoken by the Azure Neural voice). `plan` is kept so another voice
 * can be rendered later without drafting a new lesson (never sent to learners); `voices` = the other voices rendered so far.
 * `planSources` = the knowledge documents that plan was written from (admin-only): once one is removed, the plan is not voiced again.
 */
export interface InteractiveVideo extends VoiceVideo { voice?: NarrationVoiceId; plan?: TutorialPlan; planSources?: CitedDocument[]; voices?: Partial<Record<NarrationVoiceId, VoiceVideo>> }
export type LessonJobStatus = 'running' | 'done' | 'failed';
export interface LessonVideoJob { lessonId: string; language: TutorialLanguage; voice: NarrationVoiceId; /** True: only voices the stored lesson plan again (a learner picked another voice). */ addVoice: boolean; status: LessonJobStatus; done: number; total: number; error?: string; startedAt: string }

const jobs = new Map<string, LessonVideoJob>();
let queue: Promise<void> = Promise.resolve();

export const getLessonVideoJob = (lessonId: string) => jobs.get(lessonId) ?? null;

export function storedVideos(lesson: { generatedContent?: unknown }): Partial<Record<TutorialLanguage, InteractiveVideo>> {
  const content = lesson.generatedContent;
  const map = content && typeof content === 'object' && !Array.isArray(content) ? (content as { interactive?: unknown }).interactive : null;
  return map && typeof map === 'object' ? (map as Partial<Record<TutorialLanguage, InteractiveVideo>>) : {};
}

/** Length in seconds of the lesson's main AI video in one language, or null (readyCourseAgent/lessonDurations.ts). */
export function interactiveVideoSeconds(lesson: { generatedContent?: unknown }, language: string): number | null {
  const seconds = storedVideos(lesson)[language as TutorialLanguage]?.seconds;
  return typeof seconds === 'number' && seconds > 0 ? seconds : null;
}

function withoutOverlays<T extends VoiceVideo>({ captions, callouts: _callouts, ...video }: T): Omit<T, 'captions' | 'callouts'> & { hasCaptions?: boolean } {
  return { ...video, ...(captions?.length ? { hasCaptions: true } : {}) };
}

/** What the learner page needs per language: the video and its (timed) checkpoints, without the stored lesson plan. */
export function lessonInteractiveVideos(lesson: { generatedContent?: unknown }): Partial<Record<TutorialLanguage, PublicVideo>> {
  const out: Partial<Record<TutorialLanguage, PublicVideo>> = {};
  for (const [language, video] of Object.entries(storedVideos(lesson))) {
    const { plan, planSources: _planSources, voices, ...own } = video as InteractiveVideo;
    // `canRevoice`: the stored plan lets a learner pick another voice (older videos have none).
    out[language as TutorialLanguage] = {
      ...withoutOverlays(own),
      ...(voices ? { voices: Object.fromEntries(Object.entries(voices).map(([id, v]) => [id, withoutOverlays(v)])) } : {}),
      ...(plan ? { canRevoice: true } : {}),
    };
  }
  return out;
}

/** What an admin sees about each stored video: its voice (none = an old Azure video), whether its plan is stored, and the other voices made so far. */
export function lessonVideoStatus(lesson: { generatedContent?: unknown }): Partial<Record<TutorialLanguage, { voice?: NarrationVoiceId; hasPlan: boolean; voices: NarrationVoiceId[] }>> {
  const out: Partial<Record<TutorialLanguage, { voice?: NarrationVoiceId; hasPlan: boolean; voices: NarrationVoiceId[] }>> = {};
  for (const [language, video] of Object.entries(storedVideos(lesson))) {
    out[language as TutorialLanguage] = { voice: video.voice, hasPlan: !!video.plan, voices: Object.keys(video.voices ?? {}) as NarrationVoiceId[] };
  }
  return out;
}

/** Jobs running or waiting on the server right now (the queue is in memory), optionally only those of the given lessons. */
export const listLessonVideoJobs = (lessonIds?: Set<string>): LessonVideoJob[] =>
  [...jobs.values()].filter((j) => j.status === 'running' && (!lessonIds || lessonIds.has(j.lessonId)));

const voiceJobKey = (lessonId: string, language: TutorialLanguage, voice: NarrationVoiceId) => `${lessonId}:${language}:${voice}`;
export const getLessonVoiceJob = (lessonId: string, language: TutorialLanguage, voice: NarrationVoiceId) => jobs.get(voiceJobKey(lessonId, language, voice)) ?? null;
/** The voice's own video (the main one when it was rendered in that voice), or null while it still has to be made. */
export function lessonVoiceVideo(lesson: { generatedContent?: unknown }, language: TutorialLanguage, voice: NarrationVoiceId): PublicVoiceVideo | null {
  const base = storedVideos(lesson)[language];
  if (!base) return null;
  if (base.voice === voice) {
    // Goes to learners: only the video itself, never the stored lesson plan or its sources.
    const { mp4Url, coverUrl, seconds, checkpoints, renderedAt, captions } = base;
    return withoutOverlays({ mp4Url, ...(coverUrl ? { coverUrl } : {}), seconds, checkpoints, renderedAt, captions });
  }
  const other = base.voices?.[voice];
  return other ? withoutOverlays(other) : null;
}

const round = (seconds: number) => Math.round(seconds * 100) / 100;
const clip = (s: string | null | undefined, max: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * The lesson plan for a full (re)build: a saved draft that still fits (same language, rules, lesson text) is reused, so a re-run after a restart or a
 * failed render pays the text model nothing; otherwise the model drafts it and the plan is saved at once, before the render starts. The finished
 * video the learners watch is not touched until the render completes.
 */
async function draftOrReuse(job: LessonVideoJob, facts: LessonFacts, practiceMinutes: number): Promise<TutorialPlan> {
  const hash = draftSourceHash(facts, job.language, practiceMinutes);
  const row = await prisma.lesson.findUniqueOrThrow({ where: { id: job.lessonId }, select: { generatedContent: true } });
  const saved = reusableDraft(row.generatedContent, job.language, hash, practiceMinutes);
  if (saved) return saved;
  const plan = await draftFullLessonPlan(facts, job.language, practiceMinutes);
  // Read again: drafting took a while and other generation may have saved to generatedContent meanwhile.
  const fresh = await prisma.lesson.findUniqueOrThrow({ where: { id: job.lessonId }, select: { generatedContent: true } });
  await prisma.lesson.update({ where: { id: job.lessonId }, data: { generatedContent: withDraft(fresh.generatedContent, { plan, language: job.language, sourceHash: hash }) as unknown as Prisma.InputJsonValue } });
  return plan;
}

async function run(job: LessonVideoJob): Promise<void> {
  const out = path.join(os.tmpdir(), `cdc-lesson-iv-${job.lessonId}-${job.language}.mp4`);
  const cover = out.replace(/\.mp4$/, '-cover.png');
  try {
    const stored = storedVideos(await prisma.lesson.findUniqueOrThrow({ where: { id: job.lessonId }, select: { generatedContent: true } }))[job.language];
    if (job.addVoice && !stored?.plan) throw new Error('This video lesson has no stored plan to voice again. Generate the video lesson again first.');
    const lesson = await prisma.lesson.findUnique({
      where: { id: job.lessonId },
      select: { title: true, titleEn: true, assignmentPrompt: true, assignmentPromptEn: true, conspectusKa: true, conspectusEn: true, generatedContent: true, section: { select: { title: true, titleEn: true, course: { select: { title: true, titleEn: true, language: true, teachingLanguages: true } } } } },
    });
    if (!lesson) throw new Error('Lesson not found.');
    const ka = job.language === 'ka';
    // A lesson built from knowledge sources is taught from them alone (lessonDraft.ts: "teach only what the lesson data supports").
    // Another voice speaks the stored plan: it needs no passages, but the plan's documents must still be published.
    if (job.addVoice) await assertPlanSourcesLive(stored?.planSources);
    const grounding = job.addVoice ? null : await groundLesson(lesson);
    const facts: LessonFacts = {
      course: clip(ka ? lesson.section.course.title : lesson.section.course.titleEn || lesson.section.course.title, 160),
      section: clip(ka ? lesson.section.title : lesson.section.titleEn || lesson.section.title, 160),
      title: clip(ka ? lesson.title : lesson.titleEn || lesson.title, 160),
      notes: grounding ? groundingNotes(grounding) : clip(lesson.conspectusKa || lesson.conspectusEn, 3500),
      assignment: clip(lesson.assignmentPrompt || lesson.assignmentPromptEn, 600),
    };
    const practiceMinutes = lesson.assignmentPrompt || lesson.assignmentPromptEn ? DEFAULT_PRACTICE_MINUTES : 0;
    let plan: TutorialPlan;
    if (job.addVoice && stored?.plan) plan = stored.plan;
    else plan = await draftOrReuse(job, facts, practiceMinutes);
    // Another voice says the same lines, so it keeps the cards of the main video (a video older than the cards gets its takeaways).
    const cards = (job.addVoice && stored?.callouts) || planCallouts(plan, grounding);
    const { seconds, timings, cues } = await renderTutorialVideo({
      plan, language: job.language, music: null, outMp4: out, outCover: cover,
      // Gemini TTS is the lesson narrator. Without its key, other languages keep their Azure voice, while Georgian fails (it is never voiced by Azure).
      voice: isGeminiTtsConfigured() ? job.voice : undefined,
      maxCaptions: MAX_LESSON_CAPTIONS,
      // The player draws them, so a learner can turn them off.
      burnCaptions: false,
      onProgress: (done, total) => { job.done = done; job.total = total; },
    });
    const captions: CaptionCue[] = cues.map((c) => ({ start: round(c.start), end: round(c.end), text: c.text }));
    const stamp = `${job.voice}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const mp4Url = await uploadImage({ buffer: await fs.promises.readFile(out), mimetype: 'video/mp4', folderName: 'lesson-videos', filename: `lesson-${job.language}-${stamp}.mp4` });
    const coverUrl = await uploadImage({ buffer: await fs.promises.readFile(cover), mimetype: 'image/png', folderName: 'lesson-videos', filename: `cover-${job.language}-${stamp}.png` });
    const video: VoiceVideo = { mp4Url, coverUrl, seconds, checkpoints: withTimestamps(plan.checkpoints, timings), captions, callouts: timeCallouts(cards, plan, captions), renderedAt: new Date().toISOString() };
    // Read again: the render took minutes and other generation may have saved to generatedContent meanwhile.
    const fresh = await prisma.lesson.findUniqueOrThrow({ where: { id: job.lessonId }, select: { generatedContent: true } });
    const content = fresh.generatedContent && typeof fresh.generatedContent === 'object' && !Array.isArray(fresh.generatedContent) ? (fresh.generatedContent as Record<string, unknown>) : {};
    const all = storedVideos({ generatedContent: content });
    const base = all[job.language];
    // A voice added later sits next to the main video; a new main video replaces all of them (its lesson text and timings are new).
    const next: InteractiveVideo = job.addVoice && base
      ? { ...base, voices: { ...base.voices, [job.voice]: video } }
      : { ...video, ...(isGeminiTtsConfigured() ? { voice: job.voice } : {}), plan, ...(grounding ? { planSources: grounding.documents } : {}) };
    const interactive = { ...all, [job.language]: next };
    // A finished video replaces the old one; only now is the saved draft of its plan no longer needed.
    const finished = job.addVoice ? content : withoutDraft(content, job.language);
    // A new main video in the course's language also becomes the lesson's shown length (learning/lessonDuration.ts).
    const duration = videoDurationPatch({ addVoice: job.addVoice, language: job.language, seconds }, lesson.section.course);
    await prisma.lesson.update({ where: { id: job.lessonId }, data: { generatedContent: { ...finished, interactive } as unknown as Prisma.InputJsonValue, ...duration } });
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

/** Starts a render unless this lesson already has one running. `voice` defaults to Aoede; only an offered voice id may reach here (routes validate it). */
export function startLessonVideoLesson(lessonId: string, language: TutorialLanguage, voice: NarrationVoiceId = DEFAULT_NARRATION_VOICE): { job: LessonVideoJob; alreadyRunning: boolean } {
  const existing = jobs.get(lessonId);
  if (existing?.status === 'running') return { job: existing, alreadyRunning: true };
  const job: LessonVideoJob = { lessonId, language, voice, addVoice: false, status: 'running', done: 0, total: 0, startedAt: new Date().toISOString() };
  jobs.set(lessonId, job);
  queue = queue.then(() => run(job)).catch(() => undefined);
  return { job, alreadyRunning: false };
}

/** Voices the stored plan of a lesson again in `voice` (a learner picked it in the player). One job per lesson + language + voice at a time. */
export function startLessonVoice(lessonId: string, language: TutorialLanguage, voice: NarrationVoiceId): { job: LessonVideoJob; alreadyRunning: boolean } {
  const key = voiceJobKey(lessonId, language, voice);
  const existing = jobs.get(key);
  if (existing?.status === 'running') return { job: existing, alreadyRunning: true };
  const job: LessonVideoJob = { lessonId, language, voice, addVoice: true, status: 'running', done: 0, total: 0, startedAt: new Date().toISOString() };
  jobs.set(key, job);
  queue = queue.then(() => run(job)).catch(() => undefined);
  return { job, alreadyRunning: false };
}
