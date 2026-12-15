/**
 * The processing chain, built the same way for the live preview (AudioContext) and the export (OfflineAudioContext), so
 * what you hear is what you export:
 *   (Signalsmith Stretch | straight buffer source) -> low cut -> 5-band EQ -> vocal remover -> fade gain -> [peak limiter] -> out
 * The stretcher is only in the path when pitch or speed is changed: at 0 semitones and 1.0x the audio goes in through
 * `bypassIn` and never touches it (true bypass, so the original is not altered by the stretcher's ~1.5 cent drift).
 * Not here: playback control (player.ts), the two-pass export with loudness normalisation (exporter.ts).
 * The worklet processors are plain JS files in public/audio-worklets/ (AudioWorklet needs a URL, and the Node tests
 * load those very files).
 */
import type { StretchNode } from 'signalsmith-stretch';
import { EngineStartError, WORKLET_INIT_TIMEOUT_MS, withDeadline } from './initGuard';
import { createStretchNode, StretchUnavailableError } from './stretchNode';
import { EQ_BAND_FREQS, EQ_BAND_TYPES, LIMITER_CEILING_DB, type EffectParams, type VocalRemoverMode } from './types';
import { dbToLinear } from './units';

const WORKLET_BASE = '/audio-worklets';
const REMOVER_MODE_INDEX: Record<VocalRemoverMode, number> = { off: 0, classic: 1, keepBass: 2, vocalBand: 3 };

const workletsLoaded = new WeakMap<BaseAudioContext, Promise<unknown>>();
export function loadWorklets(ctx: BaseAudioContext): Promise<unknown> {
  let promise = workletsLoaded.get(ctx);
  if (!promise) {
    // A browser that cannot run worklets may never settle these promises: the deadline turns that into an error.
    promise = withDeadline(
      () => Promise.all([
        ctx.audioWorklet.addModule(`${WORKLET_BASE}/limiter.worklet.js`),
        ctx.audioWorklet.addModule(`${WORKLET_BASE}/vocal-remover.worklet.js`),
      ]),
      WORKLET_INIT_TIMEOUT_MS,
      (reason) => new EngineStartError(reason),
    );
    workletsLoaded.set(ctx, promise);
  }
  return promise;
}

/** The -1 dB peak limiter on its own (the export's second pass reuses it after the loudness gain). Worklets must be loaded. */
export function createLimiter(ctx: BaseAudioContext): AudioWorkletNode {
  const limiter = new AudioWorkletNode(ctx, 'cdc-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  limiter.parameters.get('ceiling')!.value = dbToLinear(LIMITER_CEILING_DB);
  return limiter;
}

export interface Graph {
  /** `null` when the stretch engine is not used (`stretch: 'none'`) or did not start (`'optional'`). */
  stretch: StretchNode | null;
  /** True when the engine was wanted but did not start in time; key and speed changes are then unavailable. */
  stretchUnavailable: boolean;
  /** Fades the stretcher in and out when the player hands over between stretcher and bypass. */
  stretchGain: GainNode;
  /** Feed the untouched audio in here (an AudioBufferSourceNode): it joins the chain after the stretcher. */
  bypassIn: GainNode;
  /** Connect this to the destination. */
  output: AudioNode;
  fadeGain: GainNode;
  /** Applies EQ, vocal remover and limiter settings. `smooth` ramps gains (live preview) instead of jumping. */
  applyEffects(params: EffectParams, smooth: boolean): void;
  dispose(): void;
}

/** `required`: start the stretcher or throw StretchUnavailableError; `optional`: carry on without it; `none`: do not create one. */
export type StretchMode = 'required' | 'optional' | 'none';

export async function createGraph(ctx: BaseAudioContext, withLimiter: boolean, stretchMode: StretchMode = 'required'): Promise<Graph> {
  await loadWorklets(ctx);
  let stretch: StretchNode | null = null;
  let stretchUnavailable = false;
  if (stretchMode !== 'none') {
    try {
      stretch = await createStretchNode(ctx);
    } catch (err) {
      if (stretchMode === 'required' || !(err instanceof StretchUnavailableError)) throw err;
      stretchUnavailable = true;
    }
  }
  const stretchGain = ctx.createGain();
  const bypassIn = ctx.createGain();

  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.Q.value = 0.7071;
  lowCut.frequency.value = 1;

  const bands = EQ_BAND_FREQS.map((freq, i) => {
    const filter = ctx.createBiquadFilter();
    filter.type = EQ_BAND_TYPES[i];
    filter.frequency.value = freq;
    filter.Q.value = EQ_BAND_TYPES[i] === 'peaking' ? 1 : 0.7071;
    filter.gain.value = 0;
    return filter;
  });

  const remover = new AudioWorkletNode(ctx, 'cdc-vocal-remover', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  const fadeGain = ctx.createGain();
  const output = ctx.createGain();

  stretch?.connect(stretchGain);
  stretchGain.connect(lowCut);
  bypassIn.connect(lowCut);
  let tail: AudioNode = lowCut;
  for (const node of [...bands, remover, fadeGain]) {
    tail.connect(node);
    tail = node;
  }
  let limiter: AudioWorkletNode | null = null;
  if (withLimiter) {
    limiter = createLimiter(ctx);
    tail.connect(limiter);
    limiter.connect(output);
  } else {
    tail.connect(output);
  }

  const setParam = (param: AudioParam, value: number, smooth: boolean) => {
    if (smooth) param.setTargetAtTime(value, ctx.currentTime, 0.012);
    else param.value = value;
  };

  return {
    stretch,
    stretchUnavailable,
    stretchGain,
    bypassIn,
    output,
    fadeGain,
    applyEffects(params, smooth) {
      setParam(lowCut.frequency, params.eq.lowCut ? 80 : 1, smooth);
      bands.forEach((filter, i) => setParam(filter.gain, params.eq.bands[i], smooth));
      remover.parameters.get('mode')!.value = REMOVER_MODE_INDEX[params.vocalRemover];
      limiter?.parameters.get('bypass')!.setValueAtTime(params.limiter ? 0 : 1, ctx.currentTime);
    },
    dispose() {
      try { stretch?.disconnect(); } catch { /* already gone */ }
      try { bypassIn.disconnect(); } catch { /* already gone */ }
      try { output.disconnect(); } catch { /* already gone */ }
    },
  };
}

/**
 * Schedules the fade-in / fade-out gain for playback that starts at `startPos` (seconds of the edited timeline) at
 * audio-context time `when` and plays at `rate`. Fades are defined on the timeline, so they stay put when the speed
 * changes. A 10 ms ramp from silence removes the click when playback starts mid-wave (the export passes 0: it starts at
 * the very first sample and must not soften it).
 */
export function scheduleFades(
  param: AudioParam,
  when: number,
  startPos: number,
  duration: number,
  rate: number,
  fadeInSec: number,
  fadeOutSec: number,
  declick = 0.01,
  /** Gain the declick ramp starts from: silence for a fresh start, the current gain for a live change (so it never clicks or dips). */
  rampFrom = 0,
): void {
  // Two fades longer than the clip together are scaled down so they never overlap.
  const overlap = fadeInSec + fadeOutSec > duration && fadeInSec + fadeOutSec > 0 ? duration / (fadeInSec + fadeOutSec) : 1;
  const fadeIn = Math.min(fadeInSec * overlap, duration);
  const fadeOut = Math.min(fadeOutSec * overlap, duration);
  const gainAt = (pos: number) => {
    let g = 1;
    if (fadeIn > 0 && pos < fadeIn) g = Math.min(g, pos / fadeIn);
    if (fadeOut > 0 && pos > duration - fadeOut) g = Math.min(g, Math.max(0, (duration - pos) / fadeOut));
    return g;
  };
  param.cancelScheduledValues(when);
  if (declick > 0) {
    param.setValueAtTime(rampFrom, when);
    param.linearRampToValueAtTime(gainAt(startPos), when + declick);
  } else {
    param.setValueAtTime(gainAt(startPos), when);
  }
  if (fadeIn > 0 && startPos < fadeIn) param.linearRampToValueAtTime(1, when + (fadeIn - startPos) / rate);
  if (fadeOut > 0 && startPos < duration) {
    const holdFrom = Math.max(startPos, duration - fadeOut);
    param.setValueAtTime(gainAt(holdFrom), when + Math.max(declick, (holdFrom - startPos) / rate));
    param.linearRampToValueAtTime(0, when + (duration - startPos) / rate);
  }
}
