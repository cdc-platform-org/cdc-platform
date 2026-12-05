/**
 * Tempo (BPM) estimate with web-audio-beat-detector (MIT): a mono slice from the middle of the track (at most 60 s, where
 * the beat is usually steadiest) is rendered through a low-pass filter and the peak spacing is counted. The library
 * needs an OfflineAudioContext, so this runs on the main thread (the rendering itself is off-thread inside the browser).
 * It is a guess: tracks with a free tempo or a half / double-time feel come out wrong, which is why the UI offers
 * "half" and "double" buttons. Not here: key detection (keyDetect.ts, runs in a worker).
 */
import { guess } from 'web-audio-beat-detector';

const MAX_SLICE_SECONDS = 60;
const MIN_SECONDS = 8;

export interface TempoEstimate {
  bpm: number;
}

export async function detectBpm(channels: Float32Array[], sampleRate: number): Promise<TempoEstimate | null> {
  const frames = channels[0]?.length ?? 0;
  if (frames < MIN_SECONDS * sampleRate) return null;
  const sliceFrames = Math.min(frames, Math.floor(MAX_SLICE_SECONDS * sampleRate));
  const start = Math.floor((frames - sliceFrames) / 2);
  const mono = new Float32Array(sliceFrames);
  for (const data of channels) for (let i = 0; i < sliceFrames; i += 1) mono[i] += data[start + i] / channels.length;
  try {
    const buffer = new AudioBuffer({ length: sliceFrames, numberOfChannels: 1, sampleRate });
    buffer.copyToChannel(mono, 0);
    const { bpm } = await guess(buffer);
    return Number.isFinite(bpm) && bpm > 0 ? { bpm: Math.round(bpm) } : null;
  } catch {
    return null; // no clear beat found: the UI simply shows no tempo
  }
}
