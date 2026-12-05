/**
 * Opens an audio file or the sound track of a video: Mediabunny (container demux + WebCodecs decode: MP3, WAV, M4A/MP4/MOV,
 * OGG, FLAC, WebM) first, then the browser's own decodeAudioData as a fallback for codecs WebCodecs refuses.
 * The result is float channels at a rate the engine runs natively (44.1 / 48 kHz; anything else is resampled to 48 kHz).
 * The file is read in this tab and never uploaded. Not here: peaks (peaks.ts), analysis (bpm.ts, keyDetect.ts).
 */
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny';
import { LIMITS, NATIVE_RATES } from './types';

export interface DecodedAudio {
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
}

export type DecodeErrorCode = 'TOO_BIG' | 'TOO_LONG' | 'NO_AUDIO' | 'UNSUPPORTED';
export class DecodeError extends Error {
  constructor(readonly code: DecodeErrorCode, message: string) {
    super(message);
    this.name = 'DecodeError';
  }
}

export function maxSeconds(): number {
  const small = typeof navigator !== 'undefined' && ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  const phone = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return small || phone ? LIMITS.maxSecondsMobile : LIMITS.maxSecondsDesktop;
}

/** 5.1 and wider layouts are folded to stereo (front + 0.707 centre + 0.707 surround); LFE is dropped. */
function toStereoOrMono(all: Float32Array[]): Float32Array[] {
  if (all.length <= 2) return all;
  const [fl, fr, c, , sl, sr] = all;
  const length = fl.length;
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const k = 0.707;
  for (let i = 0; i < length; i += 1) {
    left[i] = (fl[i] + k * (c?.[i] ?? 0) + k * (sl?.[i] ?? 0)) / 2.4;
    right[i] = (fr[i] + k * (c?.[i] ?? 0) + k * (sr?.[i] ?? 0)) / 2.4;
  }
  return [left, right];
}

async function resampleTo(channels: Float32Array[], from: number, to: number): Promise<Float32Array[]> {
  const frames = channels[0].length;
  const source = new AudioBuffer({ length: frames, numberOfChannels: channels.length, sampleRate: from });
  channels.forEach((data, i) => source.copyToChannel(data as Float32Array<ArrayBuffer>, i));
  const outFrames = Math.ceil((frames * to) / from);
  const ctx = new OfflineAudioContext(channels.length, outFrames, to);
  const node = ctx.createBufferSource();
  node.buffer = source;
  node.connect(ctx.destination);
  node.start();
  const rendered = await ctx.startRendering();
  return channels.map((_, i) => rendered.getChannelData(i).slice());
}

async function withNativeRate(channels: Float32Array[], rate: number): Promise<DecodedAudio> {
  const native = (NATIVE_RATES as readonly number[]).includes(rate);
  const out = native ? channels : await resampleTo(channels, rate, 48000);
  const sampleRate = native ? rate : 48000;
  return { channels: out, sampleRate, durationSec: out[0].length / sampleRate };
}

async function decodeWithMediabunny(file: File, limit: number): Promise<DecodedAudio> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new DecodeError('NO_AUDIO', 'This file has no audio track.');
    const rate = track.sampleRate;
    const duration = await track.computeDuration();
    if (duration > limit) throw new DecodeError('TOO_LONG', 'The audio is too long.');
    const layout = Math.min(track.numberOfChannels, 6);
    const capacity = Math.ceil(duration * rate) + rate; // one second of slack for the last packet
    let all = Array.from({ length: layout }, () => new Float32Array(capacity));
    let at = 0;
    const sink = new AudioBufferSink(track);
    for await (const { buffer } of sink.buffers()) {
      if (at + buffer.length > all[0].length) {
        // The container's duration was optimistic: grow rather than drop the tail.
        all = all.map((old) => { const bigger = new Float32Array(old.length + rate * 10); bigger.set(old); return bigger; });
      }
      for (let c = 0; c < layout; c += 1) all[c].set(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)), at);
      at += buffer.length;
    }
    if (at === 0) throw new DecodeError('NO_AUDIO', 'No audio could be decoded from this file.');
    const trimmed = all.map((data) => data.subarray(0, at).slice());
    return withNativeRate(toStereoOrMono(trimmed), rate);
  } finally {
    input.dispose?.();
  }
}

async function decodeWithBrowser(file: File, limit: number): Promise<DecodedAudio> {
  const ctx = new OfflineAudioContext(2, 1, 48000);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new DecodeError('UNSUPPORTED', 'The browser cannot read this audio format.');
  }
  if (buffer.duration > limit) throw new DecodeError('TOO_LONG', 'The audio is too long.');
  const channels = Array.from({ length: Math.min(buffer.numberOfChannels, 2) }, (_, i) => buffer.getChannelData(i).slice());
  return { channels, sampleRate: buffer.sampleRate, durationSec: buffer.duration };
}

export async function decodeFile(file: File): Promise<DecodedAudio> {
  if (file.size > LIMITS.maxFileBytes) throw new DecodeError('TOO_BIG', 'The file is too big.');
  const limit = maxSeconds();
  try {
    return await decodeWithMediabunny(file, limit);
  } catch (err) {
    if (err instanceof DecodeError && (err.code === 'TOO_LONG' || err.code === 'NO_AUDIO')) throw err;
    return decodeWithBrowser(file, limit);
  }
}
