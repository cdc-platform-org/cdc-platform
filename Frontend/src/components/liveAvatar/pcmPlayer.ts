// ============================================================
// Plays raw 16 kHz / 16-bit / mono PCM (the avatar speech format) through the
// Web Audio API. Used by the "light mode" of the live avatar: voice only, no
// video session, so no Simli minutes are spent. The video mode never touches
// this — Simli plays its own audio through the <audio> element.
// ============================================================

export const AVATAR_SAMPLE_RATE = 16000;
const BYTES_PER_SECOND = AVATAR_SAMPLE_RATE * 2;

/** How long a PCM clip lasts, in milliseconds. */
export function pcmDurationMs(pcm: Uint8Array): number {
  return (pcm.byteLength / BYTES_PER_SECOND) * 1000;
}

export interface PcmPlayer {
  /** Resolves when the clip has finished (or was stopped). */
  play(pcm: Uint8Array): Promise<void>;
  stop(): void;
  dispose(): void;
}

export function createPcmPlayer(): PcmPlayer {
  let ctx: AudioContext | null = null;
  let current: { source: AudioBufferSourceNode; finish: () => void } | null = null;
  // Bumped by every stop(): a play() that was still waiting for the audio context to resume then knows it was cancelled.
  let generation = 0;

  const getContext = (): AudioContext => {
    if (!ctx) {
      const Ctor: typeof AudioContext = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new Ctor();
    }
    return ctx;
  };

  const stop = () => {
    generation += 1;
    if (!current) return;
    const { source, finish } = current;
    current = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // already stopped
    }
    finish();
  };

  const play = async (pcm: Uint8Array): Promise<void> => {
    stop();
    const samples = Math.floor(pcm.byteLength / 2);
    if (samples === 0) return;

    const mine = generation; // stop() above counted already; any later stop() changes it
    const audioContext = getContext();
    // Browsers keep a fresh context suspended until a user gesture; play() is
    // always reached from a click, so resuming here is allowed.
    if (audioContext.state === 'suspended') await audioContext.resume();
    if (mine !== generation) return; // stopped while the context was resuming: stay silent

    // Int16 little-endian -> Float32 [-1, 1]. Read through a DataView so the
    // result does not depend on the Uint8Array's byteOffset alignment.
    const view = new DataView(pcm.buffer, pcm.byteOffset, samples * 2);
    const buffer = audioContext.createBuffer(1, samples, AVATAR_SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) channel[i] = view.getInt16(i * 2, true) / 32768;

    await new Promise<void>((resolve) => {
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      current = { source, finish: resolve };
      source.onended = () => {
        if (current?.source === source) current = null;
        resolve();
      };
      source.start();
    });
  };

  return {
    play,
    stop,
    dispose: () => {
      stop();
      void ctx?.close().catch(() => undefined);
      ctx = null;
    },
  };
}
