/**
 * API client for the Simli live video avatar — Backend routes/liveAvatar.ts
 * (/api/live-avatar, closed test: admin tier only). The browser never sees
 * the Simli API key, only the short-lived session token from createAvatarSession.
 * UI lives in src/components/liveAvatar/.
 */
import apiClient from './apiClient';

export type AvatarLang = 'ka' | 'en';

export interface AvatarConfig {
  videoAvailable: boolean;
  speechAvailable: boolean;
  maxIdleSeconds: number;
  maxSessionSeconds: number;
}

export interface AvatarSession {
  sessionToken: string;
  maxIdleSeconds: number;
  maxSessionSeconds: number;
}

export async function getAvatarConfig(): Promise<AvatarConfig> {
  const res = await apiClient.get<{ data: AvatarConfig }>('/live-avatar/config');
  return res.data.data;
}

export async function createAvatarSession(): Promise<AvatarSession> {
  const res = await apiClient.post<{ data: AvatarSession }>('/live-avatar/session');
  return res.data.data;
}

/** Raw 16 kHz, 16-bit, mono PCM (no header) — exactly what Simli's sendAudioData takes. */
export async function synthesizeAvatarSpeech(text: string, lang: AvatarLang): Promise<Uint8Array> {
  const res = await apiClient.post<ArrayBuffer>('/live-avatar/speech', { text, lang }, { responseType: 'arraybuffer' });
  return new Uint8Array(res.data);
}
