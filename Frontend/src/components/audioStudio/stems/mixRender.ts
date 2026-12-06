/**
 * Offline render of the stem mix: every stem through its gain and pan exactly as the mixer plays it, summed into one
 * stereo AudioBuffer faster than real time. Used by the mix export, the karaoke video's audio and the Vocal Booth's
 * combined mix. Muted / not-soloed stems are left out entirely (no silent node), so they cost nothing.
 * Not here: playback (mixer.ts), loudness + encoding (engine/exporter.ts `finishExport`).
 */
import { effectiveGain, type MixState, type TrackKey } from './types';

export interface MixSource {
  key: TrackKey;
  buffer: AudioBuffer;
}

export interface RenderOptions {
  /** The render is at least this long (the Vocal Booth's take may run past the backing). */
  minFrames?: number;
  /** Adds more sound to the same render: connect your nodes to `ctx.destination` and start them at 0. */
  extra?: (ctx: OfflineAudioContext) => void;
}

/** Sum of the audible stems as a stereo buffer. */
export async function renderStemMix(sources: MixSource[], mix: MixState, sampleRate: number, options: RenderOptions = {}): Promise<AudioBuffer> {
  const available = sources.map((s) => s.key);
  const longest = sources.reduce((max, s) => Math.max(max, s.buffer.length), 0);
  const ctx = new OfflineAudioContext(2, Math.max(1, longest, options.minFrames ?? 0), sampleRate);
  for (const { key, buffer } of sources) {
    const gain = effectiveGain(mix, key, available);
    if (gain <= 0) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const gainNode = ctx.createGain();
    gainNode.gain.value = gain;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.min(1, Math.max(-1, mix[key].pan));
    source.connect(gainNode);
    gainNode.connect(pan);
    pan.connect(ctx.destination);
    source.start(0);
  }
  options.extra?.(ctx);
  return ctx.startRendering();
}
