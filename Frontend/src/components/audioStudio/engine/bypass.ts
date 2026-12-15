/**
 * "True bypass" rules, shared by the live player, the export and the stem renders: at 0 semitones and 1.0x speed the audio
 * must not go through the stretcher at all. Signalsmith Stretch is never a perfect identity (its resynthesis drifts by about
 * 1.5 cent), so the only way to leave the original untouched is to not use it. Pure, so the rules are unit-tested in Node.
 */
import type { EffectParams } from './types';

export interface Tone {
  semitones: number;
  speed: number;
}

/** No pitch change and no speed change: the stretcher is not needed. */
export const isIdentityTone = (tone: Tone): boolean => tone.semitones === 0 && tone.speed === 1;

/**
 * Every setting is at its neutral value (flat EQ, low cut off, vocal remover off, no fades, identity tone): the processed
 * audio would equal the input, so the export hands the input on without building a processing graph at all. The limiter
 * is not part of this: it is the last stage and only acts on peaks above its ceiling.
 */
export function isNeutralParams(params: EffectParams): boolean {
  return isIdentityTone(params)
    && !params.eq.lowCut
    && params.eq.bands.every((gain) => gain === 0)
    && params.vocalRemover === 'off'
    && params.fadeInSec === 0
    && params.fadeOutSec === 0;
}
