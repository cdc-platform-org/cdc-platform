/**
 * AI stem separation, the pure parts: which mixer track each stem of the separator belongs to, the names of the files handed to the
 * stem loader, and the few error codes the panel has a message for. No network, no React (the job itself is hooks/useAiStems.ts,
 * the calls are services/audioStudioService.ts), so all of it is unit-tested in Node.
 */
import type { AiStemName } from '../../../services/audioStudioService';
import type { TrackKey } from './types';

/** The separator (Demucs htdemucs_6s) names its stems differently from the mixer's rows. */
export const AI_STEM_TRACK: Record<AiStemName, TrackKey> = {
  vocals: 'leadVocals',
  drums: 'drums',
  bass: 'bass',
  guitar: 'guitar',
  piano: 'keys',
  other: 'other',
};

const LABEL: Record<AiStemName, string> = { vocals: 'Vocals', drums: 'Drums', bass: 'Bass', guitar: 'Guitar', piano: 'Piano', other: 'Other' };

/** The stems of a finished job that the mixer can take, in the mixer's own order. Unknown names (a newer worker) are ignored. */
export function usableStems(names: readonly string[]): AiStemName[] {
  return (Object.keys(AI_STEM_TRACK) as AiStemName[]).filter((name) => names.includes(name));
}

/** "Song (Drums).flac": the loader derives the project name from the first file, and drops a trailing "(...)". */
export function stemFileName(songName: string, stem: AiStemName): string {
  const base = songName.replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 80) || 'song';
  return `${base} (${LABEL[stem]}).flac`;
}

/** Every reason the AI separation can stop; the panel shows one message for each (ai.stems.errors.*). */
export const AI_STEM_ERRORS = [
  'CREDITS_EXHAUSTED', 'WORKER_DOWN', 'WORKER_BUSY', 'TOO_LONG', 'TOO_BIG', 'UNREADABLE', 'ALREADY_RUNNING', 'RATE_LIMITED',
  'AI_UNAVAILABLE', 'JOB_EXPIRED', 'FAILED', 'NETWORK', 'TIMEOUT', 'DOWNLOAD_FAILED', 'LOAD_FAILED',
] as const;
export type AiStemError = (typeof AI_STEM_ERRORS)[number];

/** The server's answer code as one of ours; anything else is a plain FAILED. */
export function asStemError(code: string): AiStemError {
  if (code === 'JOB_NOT_FOUND') return 'JOB_EXPIRED';
  if ((AI_STEM_ERRORS as readonly string[]).includes(code)) return code as AiStemError;
  return 'FAILED';
}

/** A fraction 0..1 as a whole percent for the progress bar, never going backwards past what is already shown. */
export function percent(fraction: number, shown = 0): number {
  const next = Math.round(Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0)) * 100);
  return Math.max(shown, next);
}
