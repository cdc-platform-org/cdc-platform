/**
 * Stem-aware pitch and speed. A stem is turned into the version the mixer plays ("variant") like this:
 *   - Drums are NEVER pitch-shifted. At normal speed they play as the untouched original (same samples), so hits and
 *     transients keep 100% of their density; only when the speed changes do they go through the stretcher, with 0 semitones.
 *   - Every harmonic stem (voices, bass, guitar, keys, strings, wind / brass) goes through Signalsmith Stretch, rendered
 *     offline for the whole song. Voices, strings and wind keep their formants (formant compensation), so a lowered
 *     key does not turn a singer into a giant; bass, guitar and keys use the plain shifter.
 * Offline rendering keeps every stem sample-locked to the others (one AudioBufferSourceNode each, one start time), which
 * live per-stem stretchers could not guarantee, and it holds one decoded copy per stem instead of two.
 * Not here: playback (mixer.ts), where the stems come from (import.ts, aiStems.ts).
 */
import SignalsmithStretch from 'signalsmith-stretch';
import { toStereo } from '../engine/project';
import { isHarmonic, type TrackKey } from './types';

export interface PitchSpeed {
  semitones: number;
  speed: number;
}

export const IDENTITY: PitchSpeed = { semitones: 0, speed: 1 };

/** Voices, strings and wind keep their formants when shifted. */
const KEEP_FORMANTS: readonly TrackKey[] = ['leadVocals', 'backingVocals', 'strings', 'wind'];

/** What a given stem really gets for a requested key / speed: drums always keep 0 semitones. */
export function specFor(key: TrackKey, requested: PitchSpeed): PitchSpeed {
  return { semitones: isHarmonic(key) ? requested.semitones : 0, speed: requested.speed };
}

export function sameSpec(a: PitchSpeed, b: PitchSpeed): boolean {
  return a.semitones === b.semitones && a.speed === b.speed;
}

export function isIdentity(spec: PitchSpeed): boolean {
  return spec.semitones === 0 && spec.speed === 1;
}

export function toAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate });
  channels.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
  return buffer;
}

/**
 * Renders the whole stem through one stretch node, from time 0 of an offline context. The node pre-rolls its first block
 * itself, so the rendered audio starts exactly where the original does (checked in the e2e test: a shifted tone starts
 * at the same moment as an untouched drum hit). Cutting the node's reported latency off the front, as a live player
 * must for its position read-out, would here move the stem about 0.1 s too early.
 */
async function renderThroughStretch(channels: Float32Array[], sampleRate: number, key: TrackKey, spec: PitchSpeed): Promise<AudioBuffer> {
  const frames = channels[0].length;
  const outFrames = Math.max(1, Math.ceil(frames / spec.speed));
  const ctx = new OfflineAudioContext(2, outFrames, sampleRate);
  const node = await SignalsmithStretch(ctx);
  node.connect(ctx.destination);
  await node.addBuffers(toStereo(channels));
  await node.schedule({
    output: 0,
    active: true,
    input: 0,
    rate: spec.speed,
    semitones: spec.semitones,
    loopStart: 0,
    loopEnd: 0,
    formantCompensation: KEEP_FORMANTS.includes(key),
  });
  const rendered = await ctx.startRendering();
  node.disconnect();
  return rendered;
}

/** The variant of one stem for `spec` (already passed through `specFor`). Identity returns the original samples as a buffer. */
export async function renderVariant(channels: Float32Array[], sampleRate: number, key: TrackKey, spec: PitchSpeed): Promise<AudioBuffer> {
  if (isIdentity(spec)) return toAudioBuffer(channels, sampleRate);
  return renderThroughStretch(channels, sampleRate, key, spec);
}
