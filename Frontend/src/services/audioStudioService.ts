// Audio & Karaoke Studio API client (Backend routes/audioStudio.ts): what the two server-side AI helpers offer right now, AI stem
// separation (a job: start, follow, fetch the stems) and lyrics transcription with word times. The studio itself runs in the
// browser and needs none of this. Songs go to the server for the request only; the server stores nothing.
import apiClient from './apiClient';

export type AiOffReason = 'NOT_CONFIGURED' | 'WORKER_DOWN';

export interface StudioCapabilities {
  stems: { available: boolean; reason: AiOffReason | null; busy: boolean; credits: number; maxMinutes: number; maxUploadMb: number };
  lyrics: { available: boolean; reason: AiOffReason | null; credits: number; maxMinutes: number };
  /** `free`: the team is never charged. */
  balance: { free: boolean; totalAvailable: number };
}

/** The stem names the worker returns. */
export type AiStemName = 'vocals' | 'drums' | 'bass' | 'other' | 'guitar' | 'piano';

export type StemJobState =
  | { status: 'queued' | 'running'; progress: number }
  | { status: 'done'; stems: AiStemName[] }
  | { status: 'failed'; error: string | null; refunded: boolean };

export interface TimedWord { text: string; start: number; end: number }

export async function getCapabilities(signal?: AbortSignal): Promise<StudioCapabilities> {
  // A probe the user did not ask for: an expired session must not throw them out of the free studio because of it.
  const response = await apiClient.get<{ data: StudioCapabilities }>('/audio-studio/capabilities', { signal, silent401: true });
  const data = response.data?.data;
  // Whatever else answers at that address (a proxy page, an older server) is "not available", never a half-built object.
  if (!data || typeof data !== 'object' || !data.stems || !data.lyrics || !data.balance) throw new Error('Unexpected capabilities answer');
  return data;
}

export async function startStemJob(song: File, signal?: AbortSignal): Promise<{ token: string; credits: number }> {
  const form = new FormData();
  form.append('audio', song, song.name);
  form.append('consent', 'true');
  const response = await apiClient.post<{ data: { token: string; credits: number } }>('/audio-studio/stems', form, { signal, timeout: 5 * 60 * 1000 });
  return response.data.data;
}

export async function getStemJob(token: string, signal?: AbortSignal): Promise<StemJobState> {
  const response = await apiClient.get<{ data: StemJobState }>(`/audio-studio/stems/${encodeURIComponent(token)}`, { signal });
  return response.data.data;
}

export async function downloadStem(token: string, name: AiStemName, signal?: AbortSignal): Promise<Blob> {
  const response = await apiClient.get<Blob>(`/audio-studio/stems/${encodeURIComponent(token)}/files/${name}`, { signal, responseType: 'blob', timeout: 5 * 60 * 1000 });
  return response.data;
}

/** Tells the server every stem arrived, so it can free its copy. Best effort. */
export async function finishStemJob(token: string): Promise<void> {
  try {
    await apiClient.delete(`/audio-studio/stems/${encodeURIComponent(token)}`);
  } catch {
    // The server deletes it by itself after a while.
  }
}

export async function transcribeLyrics(wav: Blob, locale: string | null, signal?: AbortSignal): Promise<{ words: TimedWord[]; credits: number }> {
  const form = new FormData();
  form.append('audio', wav, 'song.wav');
  form.append('consent', 'true');
  if (locale) form.append('locale', locale);
  const response = await apiClient.post<{ data: { words: TimedWord[]; credits: number } }>('/audio-studio/lyrics/transcribe', form, { signal, timeout: 5 * 60 * 1000 });
  return response.data.data;
}

export interface StudioApiError {
  /** The server's answer code (CREDITS_EXHAUSTED, WORKER_DOWN, TOO_LONG, ...), or NETWORK when nothing answered. */
  code: string;
  needed?: number;
  available?: number;
}

/** Reads the API's error answer, also when it came back as a Blob (a failed file download). Never throws. */
export async function studioErrorOf(err: unknown): Promise<StudioApiError> {
  const response = (err as { response?: { status?: number; data?: unknown } })?.response;
  if (!response) return { code: 'NETWORK' };
  let data = response.data;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try { data = JSON.parse(await data.text()); } catch { data = null; }
  }
  const body = (data && typeof data === 'object' ? data : {}) as { code?: unknown; needed?: unknown; available?: unknown };
  const code = typeof body.code === 'string' ? body.code : response.status === 429 ? 'RATE_LIMITED' : 'FAILED';
  return { code, needed: typeof body.needed === 'number' ? body.needed : undefined, available: typeof body.available === 'number' ? body.available : undefined };
}
