/**
 * Export: renders the edited timeline through the same chain as the preview, faster than real time, then writes WAV / MP3.
 *   pass 1  working audio -> Signalsmith (pitch + speed) -> EQ -> vocal remover -> fades            (no limiter)
 *           At 0 semitones and 1.0x the stretcher is skipped (true bypass), and when every other setting is neutral too
 *           the working audio itself is the pass-1 result: the original reaches the encoder untouched.
 *   measure integrated loudness (LUFS) -> gain that reaches the target (optional "normalise")
 *   pass 2  pass-1 audio -> gain -> -1 dB look-ahead limiter                                         (cheap, no stretch)
 * Doing the limiter in a second pass is what lets loudness normalisation lift a track without ever clipping.
 * Everything stays in this tab. Not here: the file encoders (wav.ts, mp3.ts), saving the file (download.ts).
 */
import { isIdentityTone, isNeutralParams } from './bypass';
import { StretchUnavailableError } from './initGuard';
import { createGraph, createLimiter, loadWorklets, scheduleFades } from './graph';
import { integratedLoudness, samplePeakDb } from './lufs';
import { encodeMp3 } from './mp3';
import { buildWorkingChannels, toAudioBuffer, toStereo } from './project';
import { dbToLinear, limiterLatencyFrames } from './units';
import { encodeWav } from './wav';
import { MAX_NORMALIZE_BOOST_DB, type EffectParams, type ExportFormat, type Mp3Bitrate, type Segment, type WavBits } from './types';

export type ExportStage = 'render' | 'loudness' | 'limit' | 'encode';

export interface ExportOptions {
  source: Float32Array[];
  sampleRate: number;
  segments: Segment[];
  params: EffectParams;
  format: ExportFormat;
  wavBits: WavBits;
  mp3Kbps: Mp3Bitrate;
  /** Target in LUFS, or `null` to keep the level as it is. */
  normalizeLufs: number | null;
  onProgress?: (stage: ExportStage, fraction: number | null) => void;
  signal?: AbortSignal;
}

export interface ExportStats {
  /** Loudness of the file that was written; `null` for silence. */
  lufsAfter: number | null;
  /** Highest sample of the file, dBFS. */
  peakDb: number | null;
  gainDb: number;
  /** The loudness that was asked for (`null` without normalising); the result can fall short when peaks had to be limited. */
  targetLufs: number | null;
}

export interface ExportResult {
  data: ArrayBuffer;
  mime: string;
  extension: 'wav' | 'mp3';
  stats: ExportStats;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
}

const finite = (value: number): number | null => (Number.isFinite(value) ? value : null);

/**
 * Pass 1. Returns the chain's output as an AudioBuffer (stereo, `sampleRate`, length = edited length / speed).
 * Identity pitch and speed never touch the stretcher; with everything neutral nothing touches the audio at all.
 */
async function renderChain(working: Float32Array[], sampleRate: number, params: EffectParams): Promise<AudioBuffer> {
  const stereo = toStereo(working);
  if (isNeutralParams(params)) return toAudioBuffer(stereo, sampleRate);
  const frames = working[0].length;
  const identity = isIdentityTone(params);
  const outFrames = Math.max(1, Math.ceil(frames / params.speed));
  const ctx = new OfflineAudioContext(2, outFrames, sampleRate);
  const graph = await createGraph(ctx, false, identity ? 'none' : 'required');
  graph.applyEffects(params, false);
  graph.output.connect(ctx.destination);
  scheduleFades(graph.fadeGain.gain, 0, 0, frames / sampleRate, params.speed, params.fadeInSec, params.fadeOutSec, 0);
  if (identity) {
    const source = ctx.createBufferSource();
    source.buffer = toAudioBuffer(stereo, sampleRate);
    source.connect(graph.bypassIn);
    source.start(0);
  } else if (graph.stretch) {
    await graph.stretch.addBuffers(stereo);
    await graph.stretch.schedule({ output: 0, active: true, input: 0, rate: params.speed, semitones: params.semitones, loopStart: 0, loopEnd: 0 });
  } else {
    throw new StretchUnavailableError('failed');
  }
  const rendered = await ctx.startRendering();
  graph.dispose();
  return rendered;
}

/** Pass 2. The limiter delays the audio by its look-ahead, so the render is that much longer and the lead-in is dropped. */
async function gainAndLimit(buffer: AudioBuffer, gain: number): Promise<Float32Array[]> {
  const latency = limiterLatencyFrames(buffer.sampleRate);
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, buffer.length + latency, buffer.sampleRate);
  await loadWorklets(ctx);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gainNode = ctx.createGain();
  gainNode.gain.value = gain;
  const limiter = createLimiter(ctx);
  source.connect(gainNode);
  gainNode.connect(limiter);
  limiter.connect(ctx.destination);
  source.start(0);
  const out = await ctx.startRendering();
  return Array.from({ length: out.numberOfChannels }, (_, c) => out.getChannelData(c).subarray(latency, latency + buffer.length));
}

/** What the shared tail of every export needs (the editor's and the stem mixer's): loudness, limiter and the file encoder. */
export interface FinishOptions {
  sampleRate: number;
  /** The -1 dB limiter at the end; always on when normalising, because a gain lift needs it. */
  limiter: boolean;
  format: ExportFormat;
  wavBits: WavBits;
  mp3Kbps: Mp3Bitrate;
  normalizeLufs: number | null;
  onProgress?: (stage: ExportStage, fraction: number | null) => void;
  signal?: AbortSignal;
}

/** Everything after the render: optional loudness gain, the limiter, then the WAV / MP3 file. Shared by every export in the studio. */
export async function finishExport(rendered: AudioBuffer, options: FinishOptions): Promise<ExportResult> {
  const { sampleRate, onProgress, signal } = options;
  const useLimiter = options.limiter || options.normalizeLufs !== null;
  const renderedChannels = Array.from({ length: rendered.numberOfChannels }, (_, c) => rendered.getChannelData(c));
  let gainDb = 0;
  let lufsBefore: number | null = null;
  if (options.normalizeLufs !== null) {
    onProgress?.('loudness', null);
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the UI paint the stage before the heavy loop
    lufsBefore = finite(integratedLoudness(renderedChannels, sampleRate));
    if (lufsBefore !== null) gainDb = Math.min(MAX_NORMALIZE_BOOST_DB, options.normalizeLufs - lufsBefore);
    throwIfAborted(signal);
  }

  let finalChannels: Float32Array[] = renderedChannels;
  if (useLimiter) {
    onProgress?.('limit', null);
    finalChannels = await gainAndLimit(rendered, dbToLinear(gainDb));
    throwIfAborted(signal);
  }

  const stats: ExportStats = {
    lufsAfter: finite(integratedLoudness(finalChannels, sampleRate)),
    peakDb: finite(samplePeakDb(finalChannels)),
    gainDb,
    targetLufs: options.normalizeLufs,
  };

  if (options.format === 'wav') {
    onProgress?.('encode', null);
    return { data: encodeWav(finalChannels, sampleRate, options.wavBits), mime: 'audio/wav', extension: 'wav', stats };
  }
  const data = await encodeMp3(finalChannels, sampleRate, options.mp3Kbps, (fraction) => {
    throwIfAborted(signal);
    onProgress?.('encode', fraction);
  });
  return { data, mime: 'audio/mpeg', extension: 'mp3', stats };
}

export async function exportAudio(options: ExportOptions): Promise<ExportResult> {
  const { source, sampleRate, segments, params, signal } = options;
  const working = buildWorkingChannels(source, segments);
  if (!working[0]?.length) throw new Error('There is nothing to export.');

  options.onProgress?.('render', null);
  const rendered = await renderChain(working, sampleRate, params);
  throwIfAborted(signal);
  return finishExport(rendered, {
    sampleRate, limiter: params.limiter, format: options.format, wavBits: options.wavBits, mp3Kbps: options.mp3Kbps,
    normalizeLufs: options.normalizeLufs, onProgress: options.onProgress, signal,
  });
}
