/**
 * Audio Studio engine: the shared data model.
 * A project is one decoded source (never changed) plus an edit list (`segments`, frames of the source that stay,
 * in order) and the effect settings. Undo/redo only swaps these small objects, so no audio is copied per step.
 * Not here: playback (player.ts), offline rendering (exporter.ts), UI state (hooks/useAudioStudio.ts).
 */

/** Gains in dB of the 5 EQ bands: low shelf 100 Hz, peaking 300 Hz / 1 kHz / 3.5 kHz, high shelf 10 kHz. */
export type EqBands = [number, number, number, number, number];
export type EqPresetId = 'flat' | 'lightBass' | 'deepBass' | 'cleanVocal';
export type VocalRemoverMode = 'off' | 'classic' | 'keepBass' | 'vocalBand';

export interface Segment {
  /** First frame of the source (inclusive). */
  start: number;
  /** End frame of the source (exclusive). */
  end: number;
}

export interface EqSettings {
  bands: EqBands;
  /** 80 Hz high-pass (removes rumble / mud under a voice). */
  lowCut: boolean;
  /** `custom` once the user moves a band by hand. */
  preset: EqPresetId | 'custom';
}

export interface EffectParams {
  /** Pitch shift in semitones, -6..6 in steps of 0.5. Independent from speed. */
  semitones: number;
  /** Playback speed factor 0.5..2. Independent from pitch. */
  speed: number;
  eq: EqSettings;
  vocalRemover: VocalRemoverMode;
  /** Fades are measured on the (edited) source timeline, in seconds. */
  fadeInSec: number;
  fadeOutSec: number;
  /** Peak limiter at the end of the chain (-1 dB ceiling). */
  limiter: boolean;
}

export interface ProjectState {
  segments: Segment[];
  params: EffectParams;
}

export const PITCH_MIN = -6;
export const PITCH_MAX = 6;
export const PITCH_STEP = 0.5;
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2;
export const SPEED_STEP = 0.05;
/** Arrow keys and the transport buttons jump this many seconds; Shift + arrow jumps the fine amount. */
export const NUDGE_SEC = 5;
export const NUDGE_FINE_SEC = 1;
export const FADE_MAX_SEC = 10;
export const LIMITER_CEILING_DB = -1;

export const EQ_BAND_FREQS = [100, 300, 1000, 3500, 10000] as const;
export const EQ_BAND_TYPES = ['lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf'] as const;
export const EQ_GAIN_LIMIT_DB = 12;

export const DEFAULT_PARAMS: EffectParams = {
  semitones: 0,
  speed: 1,
  eq: { bands: [0, 0, 0, 0, 0], lowCut: false, preset: 'flat' },
  vocalRemover: 'off',
  fadeInSec: 0,
  fadeOutSec: 0,
  limiter: true,
};

/** Limits so a phone does not run out of memory: a 10 min stereo track is ~210 MB as float32 and is held 2-3 times. */
export const LIMITS = {
  maxFileBytes: 200 * 1024 * 1024,
  maxSecondsDesktop: 15 * 60,
  maxSecondsMobile: 8 * 60,
  // A file header can claim anything; these bound what we are willing to allocate memory for.
  minSampleRate: 3000,
  maxSampleRate: 768000,
  maxChannels: 32,
} as const;

/** The rate everything that is not 44.1 / 48 kHz is resampled to (also the fallback when no file is open). */
export const DEFAULT_SAMPLE_RATE = 48000;
/** A selection or loop shorter than this (seconds) is treated as an accidental click and ignored. */
export const MIN_SELECTION_SEC = 0.05;

/** Sample rates the engine runs at without resampling; any other file is resampled to DEFAULT_SAMPLE_RATE when decoded. */
export const NATIVE_RATES = [44100, 48000] as const;

/** Loudness targets for "normalise": streaming (-14), a bit quieter (-16), broadcast / EBU R128 (-23) LUFS. */
export const LOUDNESS_TARGETS = [-14, -16, -23] as const;
export type LoudnessTarget = (typeof LOUDNESS_TARGETS)[number];
/** Normalising never lifts a track by more than this, so a near-silent recording is not turned into pure noise. */
export const MAX_NORMALIZE_BOOST_DB = 20;

export const MP3_BITRATES = [128, 192, 320] as const;
export type Mp3Bitrate = (typeof MP3_BITRATES)[number];
export type WavBits = 16 | 24;
export type ExportFormat = 'wav' | 'mp3';
