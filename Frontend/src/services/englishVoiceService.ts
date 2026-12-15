/**
 * API client of the English voice practice - Backend routes/englishVoice.ts (/api/english-voice).
 * Only TEXT travels: speech is recognised and spoken in the browser (components/englishVoice/speech.ts).
 * `startup` is the learner's compact startup brief (<= 900 chars, components/englishVoice/startupContext.ts); the server caps it again.
 */
import apiClient from './apiClient';

export type VoiceSource = { kind: 'PERSONAL' | 'COURSE'; lessonId: string };
export type VoiceRole = 'INVESTOR' | 'CLIENT' | 'PARTNER' | 'CONTACT';
export interface VoiceStart {
  mode: 'DRILL' | 'ROLEPLAY';
  role: VoiceRole;
  roleTitle: string;
  lessonTitle: string;
  lessonNumber: number;
  maxReplicas: number;
  phrases: string[];
  /** true = the server uses the brief and deck saved in the course workspace. */
  courseBrief?: boolean;
}
export interface RoleplayLine { role: 'agent' | 'learner'; text: string }
export interface RoleplayFeedback { grammar: string[]; vocabulary: string[]; arguments: string[]; overall: string; score: number; improved?: Array<{ said: string; better: string }> }
export interface RoleplayTurn { reply: string; done: boolean; answersLeft: number; feedback?: RoleplayFeedback }

export async function startVoicePractice(source: VoiceSource, startup?: string): Promise<VoiceStart> {
  const res = await apiClient.post<{ data: VoiceStart }>('/english-voice/start', { source, ...(startup ? { startup } : {}) });
  return res.data.data;
}

export async function roleplayTurn(source: VoiceSource, history: RoleplayLine[], text: string | null, locale: string, startup?: string): Promise<RoleplayTurn> {
  const res = await apiClient.post<{ data: RoleplayTurn }>('/english-voice/roleplay', { source, history, text, locale, ...(startup ? { startup } : {}) });
  return res.data.data;
}

/** The server's error code (NOT_ENGLISH, NOT_ENROLLED, DAILY_LIMIT, ...) or null. */
export function voiceErrorCode(err: unknown): string | null {
  const code = (err as { response?: { data?: { code?: unknown } } })?.response?.data?.code;
  return typeof code === 'string' ? code : null;
}
