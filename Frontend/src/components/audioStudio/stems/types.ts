/**
 * Pro Stem mixer: the data model. A song is split into up to 8 stems (+ an "other" remainder some separators produce);
 * each one has its own volume, pan, solo and mute. Everything here is plain data and pure functions (unit-tested in
 * Node), so the mixer UI, the offline mix export and the Vocal Booth all agree on what is audible.
 * Not here: playback (mixer.ts), pitch / speed rendering of a stem (variants.ts), importing stems (import.ts).
 */

/** The 8 categories of the mixer, in the order the rows are shown. */
export const STEM_KEYS = ['leadVocals', 'backingVocals', 'drums', 'bass', 'guitar', 'keys', 'strings', 'wind'] as const;
export type StemKey = (typeof STEM_KEYS)[number];

/** Whatever a separator could not put into one of the 8 categories; shown as a 9th row only when it exists. */
export const OTHER_KEY = 'other' as const;
export type TrackKey = StemKey | typeof OTHER_KEY;
export const TRACK_KEYS: readonly TrackKey[] = [...STEM_KEYS, OTHER_KEY];

/** Stems that carry pitch. Drums never go through the pitch shifter: hits and transients stay 100% original. */
export const HARMONIC_KEYS: readonly TrackKey[] = ['leadVocals', 'backingVocals', 'bass', 'guitar', 'keys', 'strings', 'wind', OTHER_KEY];

export function isHarmonic(key: TrackKey): boolean {
  return HARMONIC_KEYS.includes(key);
}

export interface TrackMix {
  /** Linear gain, 0..GAIN_MAX (1 = unchanged). */
  volume: number;
  /** -1 (left) .. 1 (right). */
  pan: number;
  solo: boolean;
  mute: boolean;
}

export type MixState = Record<TrackKey, TrackMix>;

export const GAIN_MAX = 1.5;

export const DEFAULT_TRACK_MIX: TrackMix = { volume: 1, pan: 0, solo: false, mute: false };

export function defaultMix(): MixState {
  return Object.fromEntries(TRACK_KEYS.map((key) => [key, { ...DEFAULT_TRACK_MIX }])) as MixState;
}

/** A track is audible when no track is soloed (and it is not muted) or when it is itself soloed and not muted. */
export function isAudible(mix: MixState, key: TrackKey, available: readonly TrackKey[]): boolean {
  const track = mix[key];
  if (track.mute) return false;
  const anySolo = available.some((k) => mix[k].solo);
  return anySolo ? track.solo : true;
}

/** The gain a track really plays at: its volume, or 0 when it is not audible. */
export function effectiveGain(mix: MixState, key: TrackKey, available: readonly TrackKey[]): number {
  return isAudible(mix, key, available) ? Math.min(GAIN_MAX, Math.max(0, mix[key].volume)) : 0;
}

/** Stems the user can pitch (everything but drums). Also the set a chord detector listens to (without the voices). */
export function pitchedKeys(available: readonly TrackKey[]): TrackKey[] {
  return available.filter(isHarmonic);
}

/** A project holds at most this much decoded audio at once (see import.ts): 8 stems of 6 min stereo at 48 kHz are ~1.1 GB. */
export const STEM_LIMITS = {
  maxSecondsDesktop: 6 * 60,
  maxSecondsMobile: 3 * 60,
  /** Stems must be within this many seconds of each other in length (separators round to a frame or two). */
  maxLengthSkewSec: 1.5,
} as const;
