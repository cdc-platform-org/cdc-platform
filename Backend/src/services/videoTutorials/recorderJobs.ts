// Queue of screen recordings made by the tutorial recorder job (workers/tutorial-recorder, an Azure Container Apps Job).
// An admin asks for one (routes/admin/adminTutorialRecorder.ts) -> 'queued'; the job claims it -> 'recording'; it uploads each
// language and finishes -> 'review' (or 'failed'); the admin watches each language and publishes it as the item's video
// (saveLanguageResult) or closes the job. Nothing is public before that. A job made from /admin/tutorials carries a copy of the
// scripts the admin saved (services/videoTutorials/agentScripts.ts): the recorder plays those words and clicks, with no model call.
// Stored in SiteContent (page below, kept out of the public site-content route); the state changes are pure functions so they are
// tested without a database.
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { TutorialLanguage } from './plan';
import type { LanguageResult } from './jobs';
import type { AgentStep } from '../../schemas/agentScriptSchemas';

export const RECORDER_PAGE = 'video-tutorials-recorder';
export type RecorderStatus = 'queued' | 'recording' | 'review' | 'failed' | 'closed';
export interface RecorderResult extends LanguageResult { publishedAt?: string }
export interface RecorderJob {
  id: string;
  itemKey: string;
  title: string;
  storyboard: string;
  languages: TutorialLanguage[];
  /** The approved script of each language, copied when the recording was asked for (later edits do not change it). Jobs queued
   * before scripts existed have none; the recorder then uses the tool file as before. */
  scripts?: Partial<Record<TutorialLanguage, AgentStep[]>>;
  status: RecorderStatus;
  createdAt: string;
  createdById: string;
  /** Whether the Azure job was asked to start: 'started', or why not ('not-configured' / 'failed'). A queued job also runs on the next start. */
  launch?: 'started' | 'not-configured' | 'failed';
  claimedAt?: string;
  finishedAt?: string;
  error?: string;
  results: Partial<Record<TutorialLanguage, RecorderResult>>;
}

/** A recording that has not finished in this time is given up: the Azure job's replica timeout (provision.ps1) is 60 minutes, so
 * a run that was killed cannot still be working. Its uploaded languages stay for review. */
export const RECORDING_TIMEOUT_MS = 65 * 60 * 1000;
/** A job nobody claimed in this time (the Azure job never ran) is given up. */
export const QUEUE_TIMEOUT_MS = 24 * 60 * 60 * 1000;
const KEEP = 40;

export const newJobId = () => `rec_${crypto.randomBytes(8).toString('hex')}`;

/** Times out what can no longer finish. Returns a new list. */
export function expireStale(jobs: RecorderJob[], now: number): RecorderJob[] {
  return jobs.map((j) => {
    if (j.status === 'recording' && now - Date.parse(j.claimedAt ?? j.createdAt) > RECORDING_TIMEOUT_MS) {
      return { ...j, status: Object.keys(j.results).length ? 'review' : 'failed', error: 'The recording did not finish in time.', finishedAt: new Date(now).toISOString() };
    }
    if (j.status === 'queued' && now - Date.parse(j.createdAt) > QUEUE_TIMEOUT_MS) {
      return { ...j, status: 'failed', error: 'The recorder never started (check the Azure job).', finishedAt: new Date(now).toISOString() };
    }
    return j;
  });
}

/** The recorder protocol that plays approved scripts (workers/tutorial-recorder sends it with its claim). */
export const SCRIPT_PROTOCOL = 2;

/** The oldest queued job becomes 'recording'; null when nothing waits. One recording at a time: none is handed out while one runs.
 * A job with approved scripts goes only to a recorder that plays them (protocol 2): an older recorder image would ignore the
 * admin's text and write its own, so such a job waits for the updated image instead. */
export function claimNext(jobs: RecorderJob[], now: number, protocol = 1): { jobs: RecorderJob[]; job: RecorderJob | null } {
  if (jobs.some((j) => j.status === 'recording')) return { jobs, job: null };
  const next = jobs
    .filter((j) => j.status === 'queued' && (protocol >= SCRIPT_PROTOCOL || !j.scripts))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!next) return { jobs, job: null };
  const job = { ...next, status: 'recording' as const, claimedAt: new Date(now).toISOString() };
  return { jobs: jobs.map((j) => (j.id === job.id ? job : j)), job };
}

/** A language result from the recorder: only while recording, only for a language that was asked for. */
export function addResult(jobs: RecorderJob[], id: string, language: TutorialLanguage, result: LanguageResult): { jobs: RecorderJob[]; error?: string } {
  const job = jobs.find((j) => j.id === id);
  if (!job || job.status !== 'recording') return { jobs, error: 'This job is not recording.' };
  if (!job.languages.includes(language)) return { jobs, error: 'This language was not asked for.' };
  return { jobs: jobs.map((j) => (j.id === id ? { ...j, results: { ...j.results, [language]: result } } : j)) };
}

export function finishJob(jobs: RecorderJob[], id: string, outcome: { ok: boolean; error?: string }, now: number): { jobs: RecorderJob[]; error?: string } {
  const job = jobs.find((j) => j.id === id);
  if (!job || job.status !== 'recording') return { jobs, error: 'This job is not recording.' };
  const hasResults = Object.keys(job.results).length > 0;
  const status: RecorderStatus = hasResults ? 'review' : 'failed';
  const error = outcome.ok ? (hasResults ? undefined : 'The recorder sent no video.') : (outcome.error || 'The recording failed.').slice(0, 1000);
  return { jobs: jobs.map((j) => (j.id === id ? { ...j, status, finishedAt: new Date(now).toISOString(), ...(error ? { error } : {}) } : j)) };
}

/** Newest first, at most KEEP; jobs still in progress or waiting for review are never dropped. */
export function trimJobs(jobs: RecorderJob[]): RecorderJob[] {
  const sorted = [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const open = sorted.filter((j) => j.status === 'queued' || j.status === 'recording' || j.status === 'review');
  const done = sorted.filter((j) => !open.includes(j));
  return [...open, ...done.slice(0, Math.max(0, KEEP - open.length))].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function read(): Promise<RecorderJob[]> {
  const row = await prisma.siteContent.findUnique({ where: { page: RECORDER_PAGE }, select: { content: true } });
  const jobs = (row?.content as { jobs?: RecorderJob[] } | null)?.jobs;
  return Array.isArray(jobs) ? jobs : [];
}

// Every change is read-modify-write of one JSON row: changes are queued one after another in this process (the backend runs
// as one instance) so a claim, an upload and an admin action never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
export function updateJobs<T>(change: (jobs: RecorderJob[]) => { jobs: RecorderJob[]; value: T }): Promise<T> {
  const run = queue.then(async () => {
    const before = expireStale(await read(), Date.now());
    const { jobs, value } = change(before);
    const content = { jobs: trimJobs(jobs) } as unknown as Prisma.InputJsonValue;
    await prisma.siteContent.upsert({ where: { page: RECORDER_PAGE }, update: { content }, create: { page: RECORDER_PAGE, content } });
    return value;
  });
  queue = run.catch(() => undefined);
  return run;
}

export async function listJobs(itemKey?: string): Promise<RecorderJob[]> {
  const jobs = expireStale(await read(), Date.now());
  return (itemKey ? jobs.filter((j) => j.itemKey === itemKey) : jobs).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
