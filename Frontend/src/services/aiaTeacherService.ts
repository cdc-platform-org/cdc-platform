/**
 * API client for the Aia language teacher — Backend routes/aiaTeacher.ts
 * (/api/aia-teacher, closed test: admin tier). Not services/languageTeacher*:
 * /api/language-teacher is the older public Smart Reader.
 *
 * Voice, speech-to-text and the video session live in liveAvatarService.ts.
 * Paid calls answer 429 with a `code` + `suggest` when a daily limit is hit;
 * they surface here as AvatarApiError (see limitInfoFrom).
 */
import apiClient from './apiClient';
import { UsageSnapshot, toApiError } from './liveAvatarService';

export type SkillId = 'speaking' | 'listening' | 'reading' | 'writing';

export interface TeacherConfig {
  sourceLanguages: { code: string }[];
  targetLanguages: { code: string; speechLocale: string; needsRomanization: boolean }[];
  levels: string[];
  skills: SkillId[];
  aiAvailable: boolean;
  speechAvailable: boolean;
  videoAvailable: boolean;
  videoIdleSeconds: number;
  usage: UsageSnapshot;
}

export interface Mcq {
  question: string;
  options: Record<'A' | 'B' | 'C' | 'D', string>;
}

export interface ListeningContent {
  title: string;
  script: string;
  romanization: string | null;
  translation: string;
  questions: Mcq[];
}
export interface ReadingContent {
  title: string;
  text: string;
  romanization: string | null;
  glossary: { term: string; reading?: string | null; meaning: string }[];
  contextNotes: string;
  questions: Mcq[];
}
export interface WritingTask {
  title: string;
  taskText: string;
  targetInstructions: string;
  minWords: number;
  hints: string[];
}
export interface SpeakingOpening {
  scenario: string;
  opening: string;
  romanization?: string | null;
}

export interface Mistake {
  category: string;
  original: string;
  correction: string;
  explanation?: string | null;
}

export interface StartInput {
  skill: SkillId;
  sourceLanguage: string;
  targetLanguage: string;
  level: string;
  topic?: string;
}
export interface StartedAttempt<C> {
  attemptId: string;
  skill: SkillId;
  content: C;
}

export interface DialogueTurn {
  reply: string;
  romanization?: string | null;
  explanation?: string | null;
  correction?: { original: string; corrected: string; note?: string | null } | null;
  pronunciationTip?: string | null;
  learnerUsedSourceLanguage?: boolean | null;
}

export interface SubmitResult {
  score: number;
  feedback: Record<string, unknown>;
  mistakes: Mistake[];
}

export interface WritingFeedback {
  corrected: string;
  summary: string;
  grammarFeedback: string[];
  styleFeedback: string[];
  strengths: string[];
}

export interface QuestionResult {
  index: number;
  correct: boolean;
  correctAnswer: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

export interface Progress {
  skills: { skill: string; attempts: number; averageScore: number | null; bestScore: number | null }[];
  recentMistakes: (Mistake & { skill: string; targetLanguage: string })[];
}

export interface DemoReply {
  answer: string;
  /** Language (voice) of `answer`: the explanation language unless the guest asked for another one. */
  answerLanguage?: string | null;
  /** Short line in the explanation language that comes back after an answer in another language. */
  returnLine?: string | null;
  example?: { text: string; romanization?: string | null; explanation: string } | null;
  wantsToClose?: boolean | null;
}

/** Every paid call returns the fresh usage snapshot so the usage bar updates without an extra request. */
export interface WithUsage<T> {
  data: T;
  usage: UsageSnapshot;
}

async function request<B>(run: () => Promise<{ data: B }>): Promise<B> {
  try {
    return (await run()).data;
  } catch (err) {
    return toApiError(err);
  }
}

// For the endpoints that answer { data: X } without a usage snapshot.
async function unwrap<X>(run: () => Promise<{ data: { data: X } }>): Promise<X> {
  return (await request(run)).data;
}

export const getTeacherConfig = () => unwrap(() => apiClient.get<{ data: TeacherConfig }>('/aia-teacher/config'));
export const getTeacherUsage = () => unwrap(() => apiClient.get<{ data: UsageSnapshot }>('/aia-teacher/usage'));
export const getProgress = (filter: { sourceLanguage?: string; targetLanguage?: string }) => unwrap(() => apiClient.get<{ data: Progress }>('/aia-teacher/progress', { params: filter }));
export const getDemoScript = (lang: string) => unwrap(() => apiClient.get<{ data: { intro: string; closing: string } }>('/aia-teacher/demo/script', { params: { lang } }));

export const startAttempt = <C>(input: StartInput) => request(() => apiClient.post<WithUsage<StartedAttempt<C>>>('/aia-teacher/attempts', input));
export const sendDialogue = (attemptId: string, body: { message?: string; needsHelp?: boolean; viaSpeech?: boolean }) =>
  request(() => apiClient.post<WithUsage<DialogueTurn>>(`/aia-teacher/attempts/${attemptId}/dialogue`, body));
export const submitAttempt = (attemptId: string, body: { answers?: Record<string, string>; text?: string }) =>
  request(() => apiClient.post<WithUsage<SubmitResult>>(`/aia-teacher/attempts/${attemptId}/submit`, body));
export const askAiaDemo = (body: { question: string; history: { role: 'aia' | 'guest'; text: string }[]; sourceLanguage: string; targetLanguage: string; replyLanguage?: string; humor?: boolean }) =>
  request(() => apiClient.post<WithUsage<DemoReply>>('/aia-teacher/demo/ask', body));
