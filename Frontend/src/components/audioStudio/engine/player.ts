/**
 * Live preview player: one AudioContext + the processing chain from graph.ts, fed with the edited timeline.
 * Position is on the edited timeline in seconds. Pitch and speed are changed while playing without a restart.
 * Not here: the edit list (project.ts), offline export (exporter.ts) and UI state (hooks/useAudioStudio.ts).
 * Memory note: the stretch node keeps its own copy of the audio; `dispose()` / `replaceAudio()` release it.
 */
import { createGraph, scheduleFades, type Graph } from './graph';
import { toStereo } from './project';
import { DEFAULT_PARAMS, type EffectParams } from './types';

type Channels = Float32Array[];

export class StudioPlayer {
  onTime: ((seconds: number) => void) | null = null;
  onEnded: (() => void) | null = null;

  private graph!: Graph;
  private duration = 0;
  private position = 0;
  private lastUpdateAt = 0;
  private playing = false;
  private loop: { start: number; end: number } | null = null;
  private params: EffectParams = DEFAULT_PARAMS;
  private disposed = false;

  private constructor(private readonly ctx: AudioContext) {}

  static async create(channels: Channels, sampleRate: number, params: EffectParams): Promise<StudioPlayer> {
    const ctx = new AudioContext({ sampleRate, latencyHint: 'interactive' });
    const player = new StudioPlayer(ctx);
    player.params = params;
    player.graph = await createGraph(ctx, true);
    player.graph.output.connect(ctx.destination);
    player.graph.applyEffects(params, false);
    await player.loadAudio(channels);
    return player;
  }

  get isPlaying(): boolean { return this.playing; }
  get length(): number { return this.duration; }

  /** Interpolated between the node's ~30 ms updates, so the playhead moves smoothly. */
  getPosition(): number {
    if (!this.playing) return this.position;
    const elapsed = (performance.now() - this.lastUpdateAt) / 1000;
    const pos = this.position + elapsed * this.params.speed;
    return this.loop ? pos : Math.min(pos, this.duration);
  }

  private async loadAudio(channels: Channels): Promise<void> {
    this.duration = channels[0].length / this.ctx.sampleRate;
    await this.graph.stretch.dropBuffers();
    await this.graph.stretch.addBuffers(toStereo(channels));
    await this.graph.stretch.setUpdateInterval(0.03, (t) => this.handleTime(t));
  }

  private handleTime(t: number): void {
    if (this.disposed || !this.playing) return;
    this.position = t;
    this.lastUpdateAt = performance.now();
    this.onTime?.(t);
    if (!this.loop && t >= this.duration - 0.03) this.finish();
  }

  private finish(): void {
    this.playing = false;
    this.position = this.duration;
    void this.graph.stretch.schedule({ output: this.ctx.currentTime, active: false });
    this.onTime?.(this.duration);
    this.onEnded?.();
  }

  private schedulePlay(input: number | undefined): void {
    const now = this.ctx.currentTime;
    const loop = this.loop;
    void this.graph.stretch.schedule({
      output: now,
      active: true,
      ...(input === undefined ? {} : { input }),
      rate: this.params.speed,
      semitones: this.params.semitones,
      loopStart: loop ? loop.start : 0,
      loopEnd: loop ? loop.end : 0,
    });
    const fade = this.graph.fadeGain.gain;
    if (loop) {
      fade.cancelScheduledValues(now);
      fade.setValueAtTime(0, now);
      fade.linearRampToValueAtTime(1, now + 0.01);
    } else {
      scheduleFades(fade, now, input ?? this.position, this.duration, this.params.speed, this.params.fadeInSec, this.params.fadeOutSec);
    }
  }

  async play(): Promise<void> {
    if (this.disposed) return;
    await this.ctx.resume();
    if (this.position >= this.duration - 0.05) this.position = this.loop ? this.loop.start : 0;
    this.playing = true;
    this.lastUpdateAt = performance.now();
    this.schedulePlay(this.position);
  }

  pause(): void {
    if (!this.playing) return;
    this.position = this.getPosition();
    this.playing = false;
    const now = this.ctx.currentTime;
    const fade = this.graph.fadeGain.gain;
    fade.cancelScheduledValues(now);
    fade.setValueAtTime(fade.value, now);
    fade.linearRampToValueAtTime(0, now + 0.015);
    // Stop the node only after the 15 ms ramp, so pausing never clicks.
    setTimeout(() => { if (!this.playing && !this.disposed) void this.graph.stretch.schedule({ output: this.ctx.currentTime, active: false, input: this.position }); }, 25);
  }

  stop(): void {
    this.pause();
    this.position = 0;
    this.onTime?.(0);
  }

  seek(seconds: number): void {
    const pos = Math.min(Math.max(0, seconds), this.duration);
    this.position = pos;
    this.lastUpdateAt = performance.now();
    if (this.playing) this.schedulePlay(pos);
    else void this.graph.stretch.schedule({ output: this.ctx.currentTime, active: false, input: pos });
    this.onTime?.(pos);
  }

  /** `null` clears the loop. A loop plays [start, end) forever and ignores the fades. */
  setLoop(loop: { start: number; end: number } | null): void {
    this.loop = loop && loop.end - loop.start > 0.05 ? loop : null;
    if (this.playing) this.schedulePlay(undefined);
  }

  setParams(params: EffectParams): void {
    const speedChanged = params.speed !== this.params.speed || params.semitones !== this.params.semitones;
    const fadeChanged = params.fadeInSec !== this.params.fadeInSec || params.fadeOutSec !== this.params.fadeOutSec;
    if (this.playing) this.position = this.getPosition();
    this.params = params;
    this.graph.applyEffects(params, true);
    if (this.playing && (speedChanged || fadeChanged)) {
      this.lastUpdateAt = performance.now();
      this.schedulePlay(undefined);
    }
  }

  /** Swaps in a new edited timeline (after trim / cut / undo / redo). */
  async replaceAudio(channels: Channels, keepPosition: number): Promise<void> {
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    await this.loadAudio(channels);
    this.position = Math.min(keepPosition, this.duration);
    this.onTime?.(this.position);
    if (wasPlaying) await this.play();
  }

  /** Frees the stretch node's copy of the audio before a memory-hungry export. */
  async releaseAudio(): Promise<void> {
    this.pause();
    await this.graph.stretch.dropBuffers();
  }

  dispose(): void {
    this.disposed = true;
    this.playing = false;
    this.graph.dispose();
    void this.ctx.close().catch(() => undefined);
  }
}
