/**
 * The recording sent for automatic lyrics timing: the lead vocals if the song has them (the cleanest thing to recognise), else
 * every stem together, as a 16 kHz mono 16-bit WAV (what the speech services want, and about 1.9 MB a minute). Built from the
 * ORIGINAL stems (the caller passes StemStudio.getOriginalBuffers, never the key- or speed-changed ones), so the word times are on the song's own timeline. Browser only
 * (OfflineAudioContext); the pure parts of the feature are aiLyrics.ts.
 */
import { encodeWav } from '../engine/wav';
import type { TrackKey } from '../stems/types';

export const LYRICS_SAMPLE_RATE = 16000;

export interface LyricsAudio {
  wav: Blob;
  /** Length of the original song. */
  seconds: number;
}

export async function buildLyricsAudio(buffers: ReadonlyArray<{ key: TrackKey; buffer: AudioBuffer }>): Promise<LyricsAudio | null> {
  if (buffers.length === 0) return null;
  const vocals = buffers.filter((entry) => entry.key === 'leadVocals');
  const chosen = vocals.length > 0 ? vocals : buffers;
  const seconds = Math.max(...chosen.map((entry) => entry.buffer.duration));
  const frames = Math.ceil(seconds * LYRICS_SAMPLE_RATE);
  if (!Number.isFinite(seconds) || frames < LYRICS_SAMPLE_RATE) return null; // under one second: nothing to recognise
  const context = new OfflineAudioContext(1, frames, LYRICS_SAMPLE_RATE);
  for (const { buffer } of chosen) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination); // the context resamples and mixes down to mono, and sums the stems
    source.start(0);
  }
  const rendered = await context.startRendering();
  return { wav: new Blob([encodeWav([rendered.getChannelData(0)], LYRICS_SAMPLE_RATE, 16)], { type: 'audio/wav' }), seconds };
}
