/**
 * API client for Aia's voice + video avatar — Backend routes/liveAvatar.ts
 * (/api/live-avatar, closed test: admin tier only). The browser never sees the
 * Simli API key, only the short-lived session token from createAvatarSession.
 *
 * Every paid call is metered per user per day on the server; when a daily
 * limit is reached the API answers 429 with a `code` + `suggest`, which these
 * functions turn into an AvatarApiError so UI code can offer audio-only or text
 * mode (see useLiveAvatar). UI lives in src/components/liveAvatar/.
 */
import apiClient, { API_BASE_URL } from './apiClient';
import { getAuthToken } from '../utils/authStorage';

/** Any language code of the registry (Backend config/languageTeacher/languages.ts), e.g. 'ka', 'en', 'zh'. */
export type AvatarLang = string;
export type AvatarSpeed = 'normal' | 'slow';

export type LimitCode = 'VIDEO_LIMIT' | 'VIDEO_BUSY' | 'TTS_LIMIT' | 'ROUNDS_LIMIT' | 'COST_CAP';
export type VideoEndReason = 'idle' | 'tab_change' | 'user' | 'limit' | 'error' | 'stale';

export interface UsageSnapshot {
  day: string;
  usage: { llmPromptTokens: number; llmCompletionTokens: number; ttsChars: number; sttSeconds: number; videoSeconds: number; practiceRounds: number };
  costUsd: { llm: number; speech: number; video: number; total: number };
  limits: { videoSeconds: number; ttsChars: number; practiceRounds: number; maxCostUsd: number };
  remaining: { videoSeconds: number; ttsChars: number; practiceRounds: number; costUsd: number };
}

export interface AvatarConfig {
  videoAvailable: boolean;
  speechAvailable: boolean;
  maxIdleSeconds: number;
  maxSessionSeconds: number;
  heartbeatSeconds: number;
  usage: UsageSnapshot;
}

export interface AvatarSession {
  sessionToken: string;
  sessionId: string;
  maxIdleSeconds: number;
  maxSessionSeconds: number;
  heartbeatSeconds: number;
}

/** A daily limit was hit (HTTP 429). `suggest` = what to offer instead. */
export interface LimitInfo {
  code: LimitCode;
  suggest: 'light' | 'text' | null;
  message: string;
}

export class AvatarApiError extends Error {
  readonly status: number;
  readonly limit: LimitInfo | null;
  constructor(message: string, status: number, limit: LimitInfo | null) {
    super(message);
    this.name = 'AvatarApiError';
    this.status = status;
    this.limit = limit;
  }
}

/** Reads the daily-limit details out of any error thrown by this module (or an axios 429), else null. */
export function limitInfoFrom(err: unknown): LimitInfo | null {
  if (err instanceof AvatarApiError) return err.limit;
  return parseLimit((err as { response?: { status?: number; data?: unknown } })?.response?.data, (err as { response?: { status?: number } })?.response?.status);
}

function parseLimit(data: unknown, status?: number): LimitInfo | null {
  if (status !== 429 || !data || typeof data !== 'object') return null;
  const d = data as { code?: unknown; suggest?: unknown; message?: unknown };
  if (typeof d.code !== 'string') return null;
  return { code: d.code as LimitCode, suggest: d.suggest === 'light' || d.suggest === 'text' ? d.suggest : null, message: typeof d.message === 'string' ? d.message : '' };
}

// `responseType: 'arraybuffer'` calls deliver their error body as bytes too.
function decodeBody(data: unknown): unknown {
  if (data instanceof ArrayBuffer) {
    try {
      return JSON.parse(new TextDecoder().decode(data));
    } catch {
      return null;
    }
  }
  return data;
}

/** Turns an axios error from the Aia APIs into an AvatarApiError (carrying the daily-limit details when it is a 429). */
export function toApiError(err: unknown): never {
  const response = (err as { response?: { status?: number; data?: unknown } })?.response;
  if (!response) throw err;
  const body = decodeBody(response.data) as { message?: string } | null;
  throw new AvatarApiError(body?.message ?? 'Request failed', response.status ?? 0, parseLimit(body, response.status));
}

export async function getAvatarConfig(): Promise<AvatarConfig> {
  const res = await apiClient.get<{ data: AvatarConfig }>('/live-avatar/config');
  return res.data.data;
}

export async function createAvatarSession(): Promise<AvatarSession> {
  try {
    const res = await apiClient.post<{ data: AvatarSession }>('/live-avatar/session');
    return res.data.data;
  } catch (err) {
    return toApiError(err);
  }
}

export interface HeartbeatResult {
  /** Non-null = hang up now ('ended' = the server already closed the session). */
  stop: LimitCode | 'ended' | null;
  remainingVideoSeconds: number;
}

export async function heartbeatAvatarSession(sessionId: string): Promise<HeartbeatResult> {
  const res = await apiClient.post<{ data: HeartbeatResult }>(`/live-avatar/session/${sessionId}/heartbeat`);
  return res.data.data;
}

export async function endAvatarSession(sessionId: string, reason: VideoEndReason): Promise<void> {
  await apiClient.post(`/live-avatar/session/${sessionId}/end`, { reason });
}

/**
 * Tells the backend the stream is over while the page is going away (tab closed, navigation). A normal axios
 * call is cancelled by the unload; a keepalive fetch survives it. Without this a closed tab would be billed its
 * whole token (see Backend videoSessions.ts).
 */
export function endAvatarSessionOnUnload(sessionId: string, reason: VideoEndReason): void {
  try {
    const token = getAuthToken();
    void fetch(`${API_BASE_URL}/live-avatar/session/${sessionId}/end`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ reason }),
    }).catch(() => undefined);
  } catch {
    // The page is closing: nothing more can be done.
  }
}

/** Raw 16 kHz, 16-bit, mono PCM (no header) — exactly what Simli's sendAudioData takes. */
export async function synthesizeAvatarSpeech(text: string, lang: AvatarLang, speed: AvatarSpeed = 'normal'): Promise<Uint8Array> {
  try {
    const res = await apiClient.post<ArrayBuffer>('/live-avatar/speech', { text, lang, speed }, { responseType: 'arraybuffer' });
    return new Uint8Array(res.data);
  } catch (err) {
    return toApiError(err);
  }
}

/** Sends a 16 kHz mono WAV clip (see wavRecorder.ts) and returns the recognised text ('' when nothing was understood). */
export async function recognizeSpeech(wav: Blob, lang: AvatarLang): Promise<string> {
  try {
    const res = await apiClient.post<{ data: { text: string } }>(`/live-avatar/stt?lang=${encodeURIComponent(lang)}`, wav, { headers: { 'Content-Type': 'audio/wav' } });
    return res.data.data.text;
  } catch (err) {
    return toApiError(err);
  }
}
