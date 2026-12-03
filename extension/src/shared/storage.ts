/**
 * chrome.storage.local wrappers: settings and lesson progress (phase 1 keeps progress on the
 * device; syncing to the CDC account comes with the backend phase).
 * The API token is stored only if the learner pastes one in Settings; it never leaves the
 * background worker except as the Authorization header to the configured CDC API origin.
 */
import type { Lang } from '../lessons/types';

export interface Settings {
  lang: Lang;
  voice: boolean;
  /** e.g. https://api.example.ge — empty = use the built-in mock responder. */
  apiBaseUrl: string;
  apiToken: string;
}

export interface LessonProgress {
  stepsDone: boolean;
  practicePassed: boolean;
  updatedAt: number;
}
export type Progress = Record<string, LessonProgress>;

export const DEFAULT_SETTINGS: Settings = { lang: 'ka', voice: false, apiBaseUrl: '', apiToken: '' };

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings as Partial<Settings> | undefined) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getProgress(): Promise<Progress> {
  const { progress } = await chrome.storage.local.get('progress');
  return (progress as Progress | undefined) ?? {};
}

export async function markProgress(lessonId: string, patch: Partial<Omit<LessonProgress, 'updatedAt'>>): Promise<void> {
  const all = await getProgress();
  const prev = all[lessonId] ?? { stepsDone: false, practicePassed: false, updatedAt: 0 };
  all[lessonId] = { ...prev, ...patch, updatedAt: Date.now() };
  await chrome.storage.local.set({ progress: all });
}
