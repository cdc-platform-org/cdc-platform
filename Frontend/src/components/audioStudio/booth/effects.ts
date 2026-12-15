/**
 * Vocal Booth effects: a rumble cut, a compressor and a reverb, built the same way for the live monitor / preview
 * (AudioContext) and the exported mix (OfflineAudioContext), so what you hear is what you export.
 *   input -> 80 Hz high-pass -> compressor -> (dry + convolution reverb) -> level -> output
 * The reverb impulse is generated (decaying stereo noise from a fixed seed): no sample files, identical every time.
 * Not here: recording (recorder.ts), placing the take on the timeline (latency.ts), the offline mix (boothMix.ts).
 */

export interface VocalFx {
  /** Level of the voice in the mix, linear 0..2 (1 = as recorded). */
  volume: number;
  compressor: { on: boolean; /** 0..1: how hard the voice is levelled. */ amount: number };
  reverb: { on: boolean; /** 0..1: how much reverb is mixed in. */ mix: number; /** Tail length, seconds. */ size: number };
}

export const DEFAULT_FX: VocalFx = {
  volume: 1,
  compressor: { on: true, amount: 0.4 },
  reverb: { on: true, mix: 0.2, size: 1.6 },
};

export const FX_LIMITS = { volumeMax: 2, reverbSizeMin: 0.4, reverbSizeMax: 4 } as const;

/** Compressor settings for an "amount" knob: 0 = gentle (-12 dB, 2:1), 1 = firm (-40 dB, 10:1) with some make-up gain. */
export function compressorSettings(amount: number): { threshold: number; ratio: number; makeupDb: number } {
  const a = Math.min(1, Math.max(0, amount));
  return { threshold: -12 - 28 * a, ratio: 2 + 8 * a, makeupDb: 6 * a };
}

/** Small deterministic pseudo-random generator (the impulse must not change from one render to the next). */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000 - 0.5;
  };
}

/** Stereo room impulse: noise with an exponential decay (about -60 dB at the end), a few ms of pre-delay. */
export function makeImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  const preDelay = Math.floor(ctx.sampleRate * 0.012);
  for (let c = 0; c < 2; c += 1) {
    const data = impulse.getChannelData(c);
    const random = lcg(1234 + c * 77);
    for (let i = preDelay; i < length; i += 1) {
      const decay = Math.pow(1 - (i - preDelay) / (length - preDelay), 3);
      data[i] = random() * 2 * decay;
    }
  }
  return impulse;
}

export interface VocalChain {
  input: AudioNode;
  output: AudioNode;
  /** Applies the settings (glides, so a slider drag never clicks; `immediate` sets them at once, for an offline render). The impulse is rebuilt only when the size changed. */
  update(fx: VocalFx, immediate?: boolean): void;
  dispose(): void;
}

export function buildVocalChain(ctx: BaseAudioContext): VocalChain {
  const input = ctx.createGain();
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 80;
  highpass.Q.value = 0.7071;
  const compressor = ctx.createDynamicsCompressor();
  compressor.knee.value = 12;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.16;
  const makeup = ctx.createGain();
  const dry = ctx.createGain();
  const convolver = ctx.createConvolver();
  const wet = ctx.createGain();
  const level = ctx.createGain();

  input.connect(highpass);
  highpass.connect(compressor);
  compressor.connect(makeup);
  makeup.connect(dry);
  makeup.connect(convolver);
  convolver.connect(wet);
  dry.connect(level);
  wet.connect(level);

  let impulseSize = 0;
  let immediate = false;
  const glide = (param: AudioParam, value: number) => { if (immediate) param.value = value; else param.setTargetAtTime(value, ctx.currentTime, 0.015); };

  return {
    input,
    output: level,
    update(fx, now = false) {
      immediate = now;
      const c = fx.compressor.on ? compressorSettings(fx.compressor.amount) : { threshold: 0, ratio: 1, makeupDb: 0 };
      glide(compressor.threshold, c.threshold);
      glide(compressor.ratio, c.ratio);
      glide(makeup.gain, Math.pow(10, c.makeupDb / 20));
      const size = Math.min(FX_LIMITS.reverbSizeMax, Math.max(FX_LIMITS.reverbSizeMin, fx.reverb.size));
      if (fx.reverb.on && size !== impulseSize) {
        convolver.buffer = makeImpulse(ctx, size);
        impulseSize = size;
      }
      const mix = fx.reverb.on ? Math.min(1, Math.max(0, fx.reverb.mix)) : 0;
      glide(dry.gain, 1 - mix * 0.5);
      glide(wet.gain, mix * 0.9);
      glide(level.gain, Math.min(FX_LIMITS.volumeMax, Math.max(0, fx.volume)));
    },
    dispose() {
      try { input.disconnect(); level.disconnect(); } catch { /* already gone */ }
    },
  };
}
