/**
 * Stem mixer playback: one AudioContext, one AudioBufferSourceNode per stem, every source started at the same context
 * time and offset, so the stems are sample-locked. Each stem runs through its own gain (volume / solo / mute) and
 * stereo panner into a master gain and the -1 dB safety limiter. The playhead is the context clock minus the output
 * latency, so it shows what you hear.
 * Not here: the mix maths (types.ts), pitch / speed rendering (variants.ts), the offline mix export (mixRender.ts).
 */
import { createLimiter, loadWorklets } from '../engine/graph';
import { effectiveGain, type MixState, type TrackKey } from './types';

interface TrackNodes {
  gain: GainNode;
  pan: StereoPannerNode;
  buffer: AudioBuffer | null;
  source: AudioBufferSourceNode | null;
}

/** Gains glide to a new value over this long so a mute / solo / slider move never clicks. */
const GAIN_GLIDE_S = 0.015;
/** A small head start so every source can be scheduled before the context reaches the start time. */
const START_DELAY_S = 0.03;

export class StemMixer {
  onEnded: (() => void) | null = null;
  /** Where the last play() was scheduled: lets the Vocal Booth line a recording up with the backing track. */
  lastStart: { ctxTime: number; offset: number } | null = null;

  private readonly tracks = new Map<TrackKey, TrackNodes>();
  private readonly master: GainNode;
  private readonly limiter: AudioWorkletNode;
  private mix: MixState | null = null;
  private offset = 0;
  private playingFrom: number | null = null;
  private playToken = 0;
  private disposed = false;

  private constructor(readonly ctx: AudioContext) {
    this.master = ctx.createGain();
    this.limiter = createLimiter(ctx);
    this.master.connect(this.limiter);
    this.limiter.connect(ctx.destination);
  }

  static async create(sampleRate: number): Promise<StemMixer> {
    const ctx = new AudioContext({ sampleRate, latencyHint: 'interactive' });
    try {
      await loadWorklets(ctx);
      return new StemMixer(ctx);
    } catch (err) {
      void ctx.close().catch(() => undefined);
      throw err;
    }
  }

  get sampleRate(): number { return this.ctx.sampleRate; }
  get isPlaying(): boolean { return this.playingFrom !== null; }
  /** The node the Vocal Booth taps to monitor or to mix against; the backing audio leaves the mixer here. */
  get output(): AudioNode { return this.master; }

  get duration(): number {
    let longest = 0;
    for (const track of this.tracks.values()) longest = Math.max(longest, track.buffer?.duration ?? 0);
    return longest;
  }

  /** The seconds of the mixer's timeline you are hearing right now. */
  getPosition(): number {
    if (this.playingFrom === null) return this.offset;
    const latency = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
    const heard = this.offset + (this.ctx.currentTime - this.playingFrom - latency);
    return Math.min(this.duration, Math.max(this.offset, heard));
  }

  /** Sets (or clears) one stem's audio. Playback is paused first: the caller restarts it when every stem has been swapped. */
  setTrackBuffer(key: TrackKey, buffer: AudioBuffer | null): void {
    if (this.isPlaying) this.pause();
    const track = this.ensureTrack(key);
    track.buffer = buffer;
    this.offset = Math.min(this.offset, this.duration);
    this.applyMix();
  }

  private ensureTrack(key: TrackKey): TrackNodes {
    let track = this.tracks.get(key);
    if (!track) {
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner();
      gain.connect(pan);
      pan.connect(this.master);
      track = { gain, pan, buffer: null, source: null };
      this.tracks.set(key, track);
    }
    return track;
  }

  /** The tracks that hold audio. */
  available(): TrackKey[] {
    return [...this.tracks.entries()].filter(([, t]) => t.buffer).map(([key]) => key);
  }

  setMix(mix: MixState): void {
    this.mix = mix;
    this.applyMix();
  }

  private applyMix(): void {
    if (!this.mix) return;
    const available = this.available();
    const now = this.ctx.currentTime;
    for (const [key, track] of this.tracks) {
      track.gain.gain.setTargetAtTime(effectiveGain(this.mix, key, available), now, GAIN_GLIDE_S);
      track.pan.pan.setTargetAtTime(Math.min(1, Math.max(-1, this.mix[key].pan)), now, GAIN_GLIDE_S);
    }
  }

  async play(): Promise<void> {
    if (this.disposed || this.duration === 0) return;
    await this.ctx.resume();
    this.stopSources();
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    const when = this.ctx.currentTime + START_DELAY_S;
    const token = (this.playToken += 1);
    let longest: AudioBufferSourceNode | null = null;
    let longestLength = 0;
    for (const track of this.tracks.values()) {
      if (!track.buffer) continue;
      const source = this.ctx.createBufferSource();
      source.buffer = track.buffer;
      source.connect(track.gain);
      source.start(when, Math.min(this.offset, track.buffer.duration));
      track.source = source;
      if (track.buffer.length > longestLength) { longest = source; longestLength = track.buffer.length; }
    }
    this.playingFrom = when;
    this.lastStart = { ctxTime: when, offset: this.offset };
    if (longest) {
      longest.onended = () => {
        if (this.playToken !== token || this.disposed) return; // stopped or restarted meanwhile
        this.offset = this.duration;
        this.playingFrom = null;
        this.onEnded?.();
      };
    }
  }

  pause(): void {
    if (this.playingFrom === null) return;
    this.offset = this.getPosition();
    this.playingFrom = null;
    this.stopSources();
  }

  stop(): void {
    this.playingFrom = null;
    this.stopSources();
    this.offset = 0;
  }

  seek(seconds: number): void {
    const target = Math.min(Math.max(0, seconds), this.duration);
    const wasPlaying = this.isPlaying;
    this.stopSources();
    this.offset = target;
    this.playingFrom = null;
    if (wasPlaying) void this.play();
  }

  private stopSources(): void {
    this.playToken += 1; // a source that ends because we stopped it must not count as "the song finished"
    for (const track of this.tracks.values()) {
      if (!track.source) continue;
      track.source.onended = null;
      try { track.source.stop(); } catch { /* not started yet */ }
      track.source.disconnect();
      track.source = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopSources();
    this.tracks.clear();
    void this.ctx.close().catch(() => undefined);
  }
}
