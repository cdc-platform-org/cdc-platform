/**
 * Background queue of tutorial renders. One render at a time on the whole server (ffmpeg is heavy), status polled by the admin
 * page. Job state lives in memory (a restart drops a running job; the admin starts it again). What a finished render produced
 * (MP4 URL, SRT text) is kept per tool/product in SiteContent page "video-tutorials-agent", so the page can show "has videos"
 * after a restart without a new table. Rendering: render.ts; HTTP: routes/admin/adminVideoTutorials.ts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { uploadImage } from '../integrations/imageStorage';
import { SlideTiming, TUTORIAL_LANGUAGES, TutorialLanguage, TutorialPlan, withTimestamps } from './plan';
import type { VoiceReport } from '../learning/lessonNarration';
import { renderTutorialVideo } from './render';

const PAGE = 'video-tutorials-agent';
const MAX_JOBS_KEPT = 30;

/** `plan` (slides; old videos may still hold checkpoints, which are never shown) and `slideTimings` are missing on videos rendered before the interactive upgrade. */
export interface LanguageResult { mp4Url: string; /** First slide as an image, for a thumbnail/cover. */ coverUrl?: string; srt: string; seconds: number; renderedAt: string; plan?: TutorialPlan; slideTimings?: SlideTiming[];
  /** Background music kept OUT of the MP4 (the player mixes it, so listeners can mute it); only when music was uploaded. */
  music?: { url: string; volume: number };
  /** Engine and voice that really spoke: Gemini TTS for Georgian (never Azure), Azure Neural 48 kHz for the rest. The admin warns only on a
   * downgrade (the free Edge fallback, or Azure's sibling voice instead of the flagship one); a Gemini-spoken video is no warning. */
  voice?: VoiceReport;
  /** 'screen-recording' = a real screen capture made with scripts/tutorial-agent and uploaded by the admin; absent = slides rendered here. */
  source?: 'screen-recording' }
export type ItemRecord = { title: string; musicName?: string } & Partial<Record<TutorialLanguage, LanguageResult>>;
export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface TutorialJob {
  id: string;
  itemKey: string;
  title: string;
  languages: TutorialLanguage[];
  status: JobStatus;
  /** Which language is being rendered and how far (caption lines done / total). */
  current: { language: TutorialLanguage; done: number; total: number } | null;
  results: Partial<Record<TutorialLanguage, LanguageResult>>;
  errors: Partial<Record<TutorialLanguage, string>>;
  createdAt: string;
}

export interface JobRequest {
  itemKey: string;
  title: string;
  plans: Partial<Record<TutorialLanguage, TutorialPlan>>;
  languages: TutorialLanguage[];
  /** Music already stored by the route (public URL) with its default volume 0..1; it is NOT mixed into the MP4. */
  music: { url: string; volume: number; name: string } | null;
}

const jobs = new Map<string, TutorialJob>();
let queue: Promise<void> = Promise.resolve();

export const getJob = (id: string) => jobs.get(id) ?? null;
export const listJobs = () => [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const isItemBusy = (itemKey: string) => [...jobs.values()].some((j) => j.itemKey === itemKey && (j.status === 'queued' || j.status === 'running'));

export async function readRecords(): Promise<Record<string, ItemRecord>> {
  const row = await prisma.siteContent.findUnique({ where: { page: PAGE }, select: { content: true } });
  const items = (row?.content as { items?: Record<string, ItemRecord> } | null)?.items;
  return items && typeof items === 'object' ? items : {};
}

async function saveRecord(itemKey: string, record: ItemRecord): Promise<void> {
  const items = await readRecords();
  items[itemKey] = record;
  const content = { items } as unknown as Prisma.InputJsonValue;
  await prisma.siteContent.upsert({ where: { page: PAGE }, update: { content }, create: { page: PAGE, content } });
}

/** Stores one finished video (a screen recording the admin uploaded) as the item's video in `language`, next to the other languages. */
export async function saveLanguageResult(itemKey: string, title: string, language: TutorialLanguage, result: LanguageResult): Promise<void> {
  const previous = (await readRecords())[itemKey];
  await saveRecord(itemKey, { ...previous, title, [language]: result });
}

async function runLanguage(job: TutorialJob, req: JobRequest, language: TutorialLanguage): Promise<void> {
  const out = path.join(os.tmpdir(), `cdc-tutorial-${job.id}-${language}.mp4`);
  const cover = path.join(os.tmpdir(), `cdc-tutorial-${job.id}-${language}-cover.png`);
  try {
    const plan = req.plans[language];
    if (!plan) throw new Error('No plan for this language.');
    const { seconds, srt, timings, voice } = await renderTutorialVideo({
      plan,
      language,
      music: null,
      outMp4: out,
      outCover: cover,
      onProgress: (done, total) => { job.current = { language, done, total }; },
    });
    const mp4Url = await uploadImage({
      buffer: await fs.promises.readFile(out),
      mimetype: 'video/mp4',
      folderName: 'video-tutorials',
      filename: `tutorial-${language}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.mp4`,
    });
    const coverUrl = await uploadImage({
      buffer: await fs.promises.readFile(cover),
      mimetype: 'image/png',
      folderName: 'video-tutorials',
      filename: `cover-${language}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.png`,
    });
    job.results[language] = {
      mp4Url, coverUrl, srt, seconds, renderedAt: new Date().toISOString(),
      plan: { ...plan, checkpoints: withTimestamps(plan.checkpoints, timings) },
      slideTimings: timings,
      ...(voice ? { voice } : {}),
      ...(req.music ? { music: { url: req.music.url, volume: req.music.volume } } : {}),
    };
  } catch (err) {
    job.errors[language] = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    console.error(`[videoTutorials] ${language} render failed for ${req.itemKey}: ${job.errors[language]}`);
  } finally {
    await fs.promises.rm(out, { force: true });
    await fs.promises.rm(cover, { force: true });
  }
}

async function run(job: TutorialJob, req: JobRequest): Promise<void> {
  job.status = 'running';
  try {
    for (const language of req.languages) await runLanguage(job, req, language);
    if (Object.keys(job.results).length) {
      const previous = (await readRecords())[req.itemKey];
      await saveRecord(req.itemKey, { ...previous, title: req.title, ...job.results, musicName: req.music?.name ?? previous?.musicName });
    }
    job.status = Object.keys(job.errors).length === req.languages.length ? 'failed' : 'done';
  } catch (err) {
    console.error('[videoTutorials] job failed:', err);
    job.status = 'failed';
    job.errors[req.languages[0]] ??= 'Could not save the result.';
  } finally {
    job.current = null;
  }
}

export function enqueueJob(req: JobRequest): TutorialJob {
  const job: TutorialJob = {
    id: crypto.randomUUID(), itemKey: req.itemKey, title: req.title, languages: req.languages, status: 'queued',
    current: null, results: {}, errors: {}, createdAt: new Date().toISOString(),
  };
  jobs.set(job.id, job);
  for (const old of listJobs().slice(MAX_JOBS_KEPT)) if (old.status === 'done' || old.status === 'failed') jobs.delete(old.id);
  queue = queue.then(() => run(job, req)).catch(() => undefined);
  return job;
}

/** Languages of an item that have a rendered video. */
export const renderedLanguages = (record: ItemRecord | undefined): TutorialLanguage[] => TUTORIAL_LANGUAGES.filter((l) => !!record?.[l]);
