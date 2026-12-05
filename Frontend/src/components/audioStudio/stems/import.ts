/**
 * Loads stem files into a mixer project: decodes each one (in this tab, nothing is uploaded), checks that they belong
 * together (same sample rate, almost the same length) and keeps the compressed File so a stem can be re-rendered for a
 * new key or speed without holding two decoded copies of it.
 * Not here: guessing which row a file belongs to (stemNames.ts), rendering a key / speed (variants.ts).
 */
import { DecodeError, decodeFile, maxSeconds } from '../engine/decode';
import { LIMITS } from '../engine/types';
import { STEM_LIMITS, type TrackKey } from './types';

export interface LoadedStem {
  key: TrackKey;
  file: File;
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
}

export type StemImportErrorCode = 'EMPTY' | 'DUPLICATE' | 'MISMATCH' | 'TOO_MANY_BYTES';
export class StemImportError extends Error {
  constructor(readonly code: StemImportErrorCode, message: string) {
    super(message);
    this.name = 'StemImportError';
  }
}

/** The longest stem the mixer accepts on this device (it holds many decoded tracks at once). */
export function maxStemSeconds(): number {
  // maxSeconds() is the shorter phone / low-memory limit on small devices.
  return maxSeconds() < LIMITS.maxSecondsDesktop ? STEM_LIMITS.maxSecondsMobile : STEM_LIMITS.maxSecondsDesktop;
}

/** Decoded stems of one song. Throws DecodeError for a file that cannot be read and StemImportError when they do not fit together. */
export async function loadStems(assignments: Array<{ key: TrackKey; file: File }>, onProgress?: (done: number, total: number) => void): Promise<LoadedStem[]> {
  if (assignments.length === 0) throw new StemImportError('EMPTY', 'No stems were chosen.');
  const keys = new Set(assignments.map((a) => a.key));
  if (keys.size !== assignments.length) throw new StemImportError('DUPLICATE', 'Two files were assigned to the same track.');
  const limit = maxStemSeconds();
  const loaded: LoadedStem[] = [];
  for (const { key, file } of assignments) {
    onProgress?.(loaded.length, assignments.length);
    const decoded = await decodeFile(file, limit);
    loaded.push({ key, file, channels: decoded.channels, sampleRate: decoded.sampleRate, durationSec: decoded.durationSec });
  }
  onProgress?.(assignments.length, assignments.length);
  const rate = loaded[0].sampleRate;
  const longest = Math.max(...loaded.map((s) => s.durationSec));
  const shortest = Math.min(...loaded.map((s) => s.durationSec));
  if (loaded.some((s) => s.sampleRate !== rate) || longest - shortest > STEM_LIMITS.maxLengthSkewSec) {
    throw new StemImportError('MISMATCH', 'The stems differ in sample rate or length, so they cannot be from the same song.');
  }
  return loaded;
}

export { DecodeError };
