/**
 * The Vocal Booth's combined mix, rendered offline: the stem mix exactly as the mixer plays it plus the recorded take,
 * placed on the timeline (latency-compensated) and sent through the vocal effects. Runs faster than real time.
 * Not here: the effects (effects.ts), the stem sum (stems/mixRender.ts), loudness and the file encoder (engine/exporter.ts).
 */
import { renderStemMix, type MixSource } from '../stems/mixRender';
import type { MixState } from '../stems/types';
import { buildVocalChain, FX_LIMITS, type VocalFx } from './effects';

export interface PlacedTake {
  buffer: AudioBuffer;
  /** Where the take starts on the backing timeline, seconds (may be slightly negative after latency compensation). */
  startSec: number;
}

/** The mix as a stereo buffer. A reverb tail after the last sung note is kept, so the song does not end abruptly. */
export async function renderBoothMix(sources: MixSource[], mix: MixState, sampleRate: number, take: PlacedTake, fx: VocalFx): Promise<AudioBuffer> {
  const tail = fx.reverb.on ? Math.min(FX_LIMITS.reverbSizeMax, fx.reverb.size) : 0;
  const minFrames = Math.ceil((Math.max(0, take.startSec) + take.buffer.duration + tail) * sampleRate);
  return renderStemMix(sources, mix, sampleRate, {
    minFrames,
    extra: (ctx) => {
      const source = ctx.createBufferSource();
      source.buffer = take.buffer;
      const chain = buildVocalChain(ctx);
      chain.update(fx, true);
      source.connect(chain.input);
      chain.output.connect(ctx.destination);
      // A take placed before time 0 (compensation) is entered that far into the recording.
      if (take.startSec >= 0) source.start(take.startSec);
      else source.start(0, -take.startSec);
    },
  });
}
