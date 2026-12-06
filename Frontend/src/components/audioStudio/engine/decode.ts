/**
 * Opens an audio file or the sound track of a video: Mediabunny (container demux + WebCodecs decode: MP3, WAV, M4A/MP4/MOV,
 * OGG, FLAC, WebM) first, then the browser's own decodeAudioData as a fallback for codecs WebCodecs refuses.
 * The result is float channels at a rate the engine runs natively (44.1 / 48 kHz; anything else is resampled to 48 kHz).
 * The file is read in this tab and never uploaded. Not here: peaks (peaks.ts), analysis (bpm.ts, keyDetect.ts).
 */
import { ALL_FORMATS, AudioBufferSink, BlobSource, Input } from 'mediabunny';
import { DEFAULT_SAMPLE_RATE, LIMITS, NATIVE_RATES } from './types';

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

/**
 * Writes one decoded chunk into `out` at frame `at`: mono stays mono, stereo is copied, wider layouts are folded to stereo
 * (front + 0.707 centre + 0.707 surround; LFE dropped). Channel order: 4 = L R SL SR, 5 = L R C SL SR, 6+ = L R C LFE SL SR
 * (+ back L / R on 7.1). Done chunk by chunk so a 5.1 file never holds six full-length arrays.
 */
function foldChunk(src: Float32Array[], out: Float32Array[], at: number): void {
  const n = src.length;
  if (out.length === 1) { out[0].set(src[0], at); return; }
  if (n <= 2) { out[0].set(src[0], at); out[1].set(src[n - 1], at); return; }
  const [fl, fr] = src;
  // 3 channels: L R C. 4: quad, no centre. 5: L R C SL SR. 6 and more: 5.1 / 7.1.
  const c = n === 4 ? undefined : src[2];
  const sl = n === 4 ? src[2] : n === 5 ? src[3] : src[4];
  const sr = n === 4 ? src[3] : n === 5 ? src[4] : src[5];
  const bl = n >= 8 ? src[6] : undefined;
  const br = n >= 8 ? src[7] : undefined;
  const k = 0.707;
  const left = out[0];
  const right = out[1];
  for (let i = 0; i < fl.length; i += 1) {
    const centre = c ? k * c[i] : 0;
    left[at + i] = (fl[i] + centre + (sl ? k * sl[i] : 0) + (bl ? k * bl[i] : 0)) / 2.4;
    right[at + i] = (fr[i] + centre + (sr ? k * sr[i] : 0) + (br ? k * br[i] : 0)) / 2.4;
  }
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
  const out = native ? channels : await resampleTo(channels, rate, DEFAULT_SAMPLE_RATE);
  const sampleRate = native ? rate : DEFAULT_SAMPLE_RATE;
  return { channels: out, sampleRate, durationSec: out[0].length / sampleRate };
}

async function decodeWithMediabunny(file: File, limit: number): Promise<DecodedAudio> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new DecodeError('NO_AUDIO', 'This file has no audio track.');
    const rate = track.sampleRate;
    // A header can claim any rate or channel count; refuse nonsense before allocating memory for it.
    if (!(rate >= LIMITS.minSampleRate && rate <= LIMITS.maxSampleRate) || !(track.numberOfChannels >= 1 && track.numberOfChannels <= LIMITS.maxChannels)) {
      throw new DecodeError('UNSUPPORTED', 'This audio format is not supported.');
    }
    const duration = await track.computeDuration();
    if (duration > limit) throw new DecodeError('TOO_LONG', 'The audio is too long.');
    // The container's own duration can lie (a few packets with huge timestamps): the decoded frames are what count.
    let maxFrames = Math.ceil(limit * rate) + rate;
    let out: Float32Array[] = []; // allocated at the first decoded chunk, when the real rate and channel layout are known
    let at = 0;
    let decodedRate = 0;
    const sink = new AudioBufferSink(track);
    for await (const { buffer } of sink.buffers()) {
      if (decodedRate === 0) {
        // The rate of the decoded samples is what counts: implicitly signalled HE-AAC is declared at half the rate the decoder outputs.
        decodedRate = buffer.sampleRate;
        if (!(decodedRate >= LIMITS.minSampleRate && decodedRate <= LIMITS.maxSampleRate)) throw new DecodeError('UNSUPPORTED', 'This audio format is not supported.');
        maxFrames = Math.ceil(limit * decodedRate) + decodedRate;
        const capacity = Math.min(Math.ceil(duration * decodedRate) + decodedRate, maxFrames); // one second of slack for the last packet
        out = Array.from({ length: buffer.numberOfChannels === 1 ? 1 : 2 }, () => new Float32Array(capacity));
      } else if (buffer.sampleRate !== decodedRate) {
        throw new DecodeError('UNSUPPORTED', 'The sample rate changes inside this file.'); // the browser fallback may cope
      }
      if (at + buffer.length > maxFrames) throw new DecodeError('TOO_LONG', 'The audio is too long.');
      if (at + buffer.length > out[0].length) {
        // The container's duration was optimistic: grow geometrically (capped) rather than drop the tail.
        const size = Math.min(maxFrames, Math.max(at + buffer.length, Math.ceil(out[0].length * 1.5)));
        out = out.map((old) => { const bigger = new Float32Array(size); bigger.set(old); return bigger; });
      }
      foldChunk(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), out, at);
      at += buffer.length;
    }
    if (at === 0) throw new DecodeError('NO_AUDIO', 'No audio could be decoded from this file.');
    return withNativeRate(out.map((data) => (at === data.length ? data : data.slice(0, at))), decodedRate);
  } finally {
    input.dispose?.();
  }
}

async function decodeWithBrowser(file: File, limit: number): Promise<DecodedAudio> {
  const ctx = new OfflineAudioContext(2, 1, DEFAULT_SAMPLE_RATE);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new DecodeError('UNSUPPORTED', 'The browser cannot read this audio format.');
  }
  if (buffer.duration > limit) throw new DecodeError('TOO_LONG', 'The audio is too long.');
  // Keep the centre / surround channels of a 5.1 file instead of silently dropping everything after the front pair.
  const channels = Array.from({ length: buffer.numberOfChannels === 1 ? 1 : 2 }, () => new Float32Array(buffer.length));
  foldChunk(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), channels, 0);
  return { channels, sampleRate: buffer.sampleRate, durationSec: buffer.duration };
}

/** `limitSeconds` is the longest audio accepted; the stem mixer passes its own, lower limit (it holds many tracks at once). */
export async function decodeFile(file: File, limitSeconds: number = maxSeconds()): Promise<DecodedAudio> {
  if (file.size > LIMITS.maxFileBytes) throw new DecodeError('TOO_BIG', 'The file is too big.');
  const limit = limitSeconds;
  try {
    return await decodeWithMediabunny(file, limit);
  } catch (err) {
    if (err instanceof DecodeError && err.code !== 'UNSUPPORTED') throw err;
    // A container we already parsed that then blew the memory budget must not get a second, unbounded decode.
    if (err instanceof RangeError) throw new DecodeError('TOO_LONG', 'The audio is too long for this device.');
    return decodeWithBrowser(file, limit);
  }
}
