/**
 * Client of the AI stem-separation worker (workers/audio-stems/, a GPU container: Demucs htdemucs_6s). The worker's HTTP
 * contract, all with `Authorization: Bearer <AUDIO_STEMS_WORKER_KEY>`:
 *   GET    /health                -> 200 { ok, busy, maxMinutes }
 *   POST   /jobs  (multipart: audio)  -> 202 { id } | 413 | 422 { code: TOO_LONG | UNREADABLE } | 429 { code: BUSY }
 *   GET    /jobs/:id              -> { status: queued | running | done | failed, progress?, stems?: [name], error?: { code } } | 404
 *   GET    /jobs/:id/stems/:name  -> the stem as FLAC (only when done)
 *   DELETE /jobs/:id              -> 204 (the browser has everything; the worker also deletes by itself after a while)
 * Every failure is mapped to a StemsWorkerError with a code the route turns into a message; response bodies of the worker are
 * never forwarded to the browser. Not here: credits and tokens (routes/audioStudio.ts, jobToken.ts), the worker's own code.
 */
import { WORKER_JOB_ID } from './jobToken';
import type { StemsWorkerConfig } from './config';

/** The stems the worker may return, as it names them; the browser maps them onto its mixer tracks. */
export const STEM_NAMES = ['vocals', 'drums', 'bass', 'other', 'guitar', 'piano'] as const;
export type StemName = (typeof STEM_NAMES)[number];

export type StemsWorkerErrorCode = 'WORKER_DOWN' | 'WORKER_BUSY' | 'TOO_LONG' | 'UNREADABLE' | 'TOO_BIG' | 'NOT_FOUND' | 'NOT_READY' | 'FAILED';

export class StemsWorkerError extends Error {
  constructor(readonly code: StemsWorkerErrorCode, message: string) {
    super(message);
    this.name = 'StemsWorkerError';
  }
}

const HEALTH_TIMEOUT_MS = 8_000;
const SUBMIT_TIMEOUT_MS = 120_000;
const STATUS_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;
const HEALTH_CACHE_MS = 15_000;

const authHeaders = (cfg: StemsWorkerConfig) => ({ Authorization: `Bearer ${cfg.key}` });

async function call(cfg: StemsWorkerConfig, path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    // `redirect: 'error'`: the worker never redirects, and following one would send the key to another host.
    return await fetch(`${cfg.url}${path}`, { ...init, redirect: 'error', headers: { ...authHeaders(cfg), ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new StemsWorkerError('WORKER_DOWN', 'The AI stem service is not reachable.');
  }
}

async function jsonBody(res: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await res.json();
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export interface WorkerHealth {
  ok: boolean;
  busy: boolean;
  maxMinutes: number | null;
}

let healthCache: { url: string; at: number; value: WorkerHealth } | null = null;

/** Whether the worker answers. Cached for a few seconds, so the page's capability checks do not each wake the GPU. */
export async function workerHealth(cfg: StemsWorkerConfig, now = Date.now()): Promise<WorkerHealth> {
  if (healthCache && healthCache.url === cfg.url && now - healthCache.at < HEALTH_CACHE_MS) return healthCache.value;
  let value: WorkerHealth = { ok: false, busy: false, maxMinutes: null };
  try {
    const res = await call(cfg, '/health', { method: 'GET' }, HEALTH_TIMEOUT_MS);
    if (res.ok) {
      const body = await jsonBody(res);
      value = { ok: body.ok !== false, busy: body.busy === true, maxMinutes: typeof body.maxMinutes === 'number' ? body.maxMinutes : null };
    }
  } catch {
    // value stays "down"
  }
  healthCache = { url: cfg.url, at: now, value };
  return value;
}

export function resetWorkerHealthCache(): void {
  healthCache = null;
}

/** Hands the song to the worker. Returns the worker's job id. */
export async function submitJob(cfg: StemsWorkerConfig, file: { buffer: Buffer; name: string; mime: string }): Promise<string> {
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(file.buffer)], { type: file.mime }), file.name.replace(/[^\w.-]+/gu, '_').slice(0, 80) || 'song');
  const res = await call(cfg, '/jobs', { method: 'POST', body: form }, SUBMIT_TIMEOUT_MS);
  if (res.status === 202 || res.status === 200) {
    const id = (await jsonBody(res)).id;
    if (typeof id === 'string' && WORKER_JOB_ID.test(id)) return id;
    throw new StemsWorkerError('FAILED', 'The AI stem service gave an unexpected answer.');
  }
  const code = (await jsonBody(res)).code;
  if (res.status === 429) throw new StemsWorkerError('WORKER_BUSY', 'The AI stem service is busy.');
  if (res.status === 413) throw new StemsWorkerError('TOO_BIG', 'This file is too large for the AI stem service.');
  if (res.status === 422) throw new StemsWorkerError(code === 'TOO_LONG' ? 'TOO_LONG' : 'UNREADABLE', 'The AI stem service cannot use this file.');
  throw new StemsWorkerError(res.status >= 500 ? 'WORKER_DOWN' : 'FAILED', 'The AI stem service could not take the job.');
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface WorkerJob {
  status: JobStatus;
  /** 0..1 */
  progress: number;
  stems: StemName[];
  /** Why it failed (only when status is "failed"). */
  error: StemsWorkerErrorCode | null;
}

const STATUSES: readonly JobStatus[] = ['queued', 'running', 'done', 'failed'];
const FAILURE_CODES: readonly StemsWorkerErrorCode[] = ['TOO_LONG', 'UNREADABLE', 'TOO_BIG'];

export async function jobStatus(cfg: StemsWorkerConfig, id: string): Promise<WorkerJob> {
  assertJobId(id);
  const res = await call(cfg, `/jobs/${id}`, { method: 'GET' }, STATUS_TIMEOUT_MS);
  if (res.status === 404) throw new StemsWorkerError('NOT_FOUND', 'The result is no longer available.');
  if (!res.ok) throw new StemsWorkerError(res.status >= 500 ? 'WORKER_DOWN' : 'FAILED', 'The AI stem service could not report on the job.');
  const body = await jsonBody(res);
  const status = STATUSES.find((s) => s === body.status);
  if (!status) throw new StemsWorkerError('FAILED', 'The AI stem service gave an unexpected answer.');
  const progress = typeof body.progress === 'number' && Number.isFinite(body.progress) ? Math.min(1, Math.max(0, body.progress)) : 0;
  const stems = Array.isArray(body.stems) ? STEM_NAMES.filter((name) => (body.stems as unknown[]).includes(name)) : [];
  const reported = body.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>).code : null;
  const error = status === 'failed' ? (FAILURE_CODES.find((c) => c === reported) ?? 'FAILED') : null;
  return { status, progress: status === 'done' ? 1 : progress, stems, error };
}

export interface StemDownload {
  body: ReadableStream<Uint8Array>;
  mime: string;
  length: number | null;
}

/** Opens one finished stem for streaming to the browser. */
export async function openStem(cfg: StemsWorkerConfig, id: string, name: StemName): Promise<StemDownload> {
  assertJobId(id);
  const res = await call(cfg, `/jobs/${id}/stems/${name}`, { method: 'GET' }, DOWNLOAD_TIMEOUT_MS);
  if (res.status === 409) throw new StemsWorkerError('NOT_READY', 'The stems are not finished yet.');
  if (res.status === 404) throw new StemsWorkerError('NOT_FOUND', 'This stem is not available.');
  if (!res.ok || !res.body) throw new StemsWorkerError(res.status >= 500 ? 'WORKER_DOWN' : 'FAILED', 'The stem could not be fetched.');
  const length = Number(res.headers.get('content-length'));
  return { body: res.body as ReadableStream<Uint8Array>, mime: 'audio/flac', length: Number.isFinite(length) && length > 0 ? length : null };
}

/** Tells the worker the results were fetched. Best effort: the worker deletes them by itself after a while anyway. */
export async function deleteJob(cfg: StemsWorkerConfig, id: string): Promise<void> {
  assertJobId(id);
  try {
    await call(cfg, `/jobs/${id}`, { method: 'DELETE' }, STATUS_TIMEOUT_MS);
  } catch {
    // nothing to do
  }
}

function assertJobId(id: string): void {
  if (!WORKER_JOB_ID.test(id)) throw new StemsWorkerError('NOT_FOUND', 'Unknown job.');
}

export function isStemName(value: string): value is StemName {
  return (STEM_NAMES as readonly string[]).includes(value);
}
