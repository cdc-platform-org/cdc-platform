/**
 * Human-friendly units: no cents, no raw ratios. Pitch is shown as a key change (+2) and the resulting key; time as m:ss.
 * Not here: any audio processing.
 */
const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export type KeyMode = 'major' | 'minor';
export interface MusicalKey {
  /** 0 = C ... 11 = B */
  pitchClass: number;
  mode: KeyMode;
}

export function keyName(key: MusicalKey): string {
  return `${SHARP[((key.pitchClass % 12) + 12) % 12]}${key.mode === 'minor' ? 'm' : ''}`;
}

/** The key after shifting by `semitones` (the fraction is dropped towards zero: +-0.5 never renames the key, +-1.5 counts as +-1). */
export function transposeKey(key: MusicalKey, semitones: number): MusicalKey {
  return { pitchClass: (((key.pitchClass + Math.trunc(semitones)) % 12) + 12) % 12, mode: key.mode };
}

/** "+2", "-1.5", "0": the label next to the pitch slider. */
export function formatSemitones(value: number): string {
  if (value === 0) return '0';
  const text = Number.isInteger(value) ? String(Math.abs(value)) : Math.abs(value).toFixed(1);
  return `${value > 0 ? '+' : '-'}${text}`;
}

/** "2x", "1.5x", "0.75x": no trailing zeros. */
export function formatSpeed(value: number): string {
  return `${parseFloat(value.toFixed(2))}x`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  const tenths = Math.floor((seconds - whole) * 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Snaps to the slider step (0.5 for pitch) so floating point drift never reaches the engine. */
export function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** Limiter lookahead in frames: the audio leaves the limiter this late. Mirrors LookaheadLimiterCore.latencyFrames in public/audio-worklets/limiter.worklet.js (a DSP test checks they agree). */
export function limiterLatencyFrames(sampleRate: number): number {
  return Math.max(1, Math.round(0.005 * sampleRate));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

