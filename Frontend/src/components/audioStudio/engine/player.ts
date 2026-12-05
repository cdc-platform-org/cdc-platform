/**
 * Live preview player: one AudioContext + the processing chain from graph.ts, fed with the edited timeline.
 * Position is on the edited timeline in seconds, corrected for the stretch node's own latency so the playhead (and a
 * paused position, Mark start, Cut) matches what you hear. Pitch and speed are changed while playing without a restart,
 * gliding to the new value in small steps so a slider drag or a Reset never clicks, stutters or jumps.
 * Not here: the edit list (project.ts), offline export (exporter.ts) and UI state (hooks/useAudioStudio.ts).
 * Memory note: the stretch node keeps its own copy of the audio; `dispose()` / `replaceAudio()` release it.
 */
import { createGraph, scheduleFades, type Graph } from './graph';
import { toStereo } from './project';
import { DEFAULT_PARAMS, MIN_SELECTION_SEC, type EffectParams } from './types';

type Channels = Float32Array[];

/** Largest change of one glide step (every RAMP_MS): the pitch moves by half a semitone, the speed by 0.1x. */
const RAMP_MS = 25;
const RAMP_SEMITONES = 0.5;
const RAMP_SPEED = 0.1;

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
  /** Pitch and speed as the stretch node currently plays them: they glide towards `params` while playing. */
  private applied = { speed: DEFAULT_PARAMS.speed, semitones: DEFAULT_PARAMS.semitones };
  private rampTimer: ReturnType<typeof setTimeout> | null = null;
  /** The stretch node's algorithmic delay (input + output), seconds; its position reports run this far ahead of the sound. */
  private latencySec = 0;
  /** schedule() calls not yet answered: the node echoes its map position (without latency) before each answer, so reports are ignored meanwhile. */
  private pendingSchedules = 0;
  private disposed = false;

  private constructor(private readonly ctx: AudioContext) {}

  static async create(channels: Channels, sampleRate: number, params: EffectParams): Promise<StudioPlayer> {
    const ctx = new AudioContext({ sampleRate, latencyHint: 'interactive' });
    try {
      const player = new StudioPlayer(ctx);
      player.params = params;
      player.applied = { speed: params.speed, semitones: params.semitones };
      player.graph = await createGraph(ctx, true);
      player.graph.output.connect(ctx.destination);
      player.graph.applyEffects(params, false);
      const latency = await player.graph.stretch.latency().catch(() => 0);
      player.latencySec = Number.isFinite(latency) && latency > 0 ? latency : 0;
      await player.loadAudio(channels);
      return player;
    } catch (err) {
      void ctx.close().catch(() => undefined); // a failed start (worklet or WASM did not load) must not leak a running context
      throw err;
    }
  }

  get isPlaying(): boolean { return this.playing; }
  get length(): number { return this.duration; }

  /** Interpolated between the node's ~30 ms updates, so the playhead moves smoothly. */
  getPosition(): number {
    if (!this.playing) return this.position;
    const elapsed = (performance.now() - this.lastUpdateAt) / 1000;
    const pos = this.position + elapsed * this.applied.speed;
    return this.loop ? pos : Math.min(pos, this.duration);
  }

  private async loadAudio(channels: Channels): Promise<void> {
    if (this.disposed) return;
    this.duration = channels[0].length / this.ctx.sampleRate;
    await this.graph.stretch.dropBuffers();
    await this.graph.stretch.addBuffers(toStereo(channels));
    await this.graph.stretch.setUpdateInterval(0.03, (t) => this.handleTime(t));
  }

  /** Every change of the stretch node goes through here so the echo it posts back can be told from a real position report. */
  private send(change: Parameters<Graph['stretch']['schedule']>[0]): void {
    this.pendingSchedules += 1;
    void this.graph.stretch.schedule(change).catch(() => undefined).finally(() => { this.pendingSchedules -= 1; });
  }

  private handleTime(t: number): void {
    if (this.disposed || !this.playing || this.pendingSchedules > 0) return;
    // The node reports the map position one output latency (at the current speed) plus one input latency ahead of the sound.
    let heard = t - (this.latencySec / 2) * (1 + this.applied.speed);
    // Just after a loop wrap the report is already past the loop start while the sound is still the loop's last moments.
    if (this.loop && heard < this.loop.start && this.position >= this.loop.start) heard += this.loop.end - this.loop.start;
    heard = Math.max(0, heard);
    this.position = heard;
    this.lastUpdateAt = performance.now();
    this.onTime?.(heard);
    if (!this.loop && heard >= this.duration - 0.03) this.finish();
  }

  private finish(): void {
    this.playing = false;
    this.position = this.duration;
    this.send({ output: this.ctx.currentTime, active: false });
    this.onTime?.(this.duration);
    this.onEnded?.();
  }

  /** `input` is where to (re)start; `undefined` keeps playing from the current place with new settings (no gain dip then). */
  private schedulePlay(input: number | undefined): void {
    const now = this.ctx.currentTime;
    const loop = this.loop;
    this.send({
      output: now,
      active: true,
      ...(input === undefined ? {} : { input }),
      rate: this.applied.speed,
      semitones: this.applied.semitones,
      loopStart: loop ? loop.start : 0,
      loopEnd: loop ? loop.end : 0,
    });
    const fade = this.graph.fadeGain.gain;
    const restart = input !== undefined;
    if (loop) {
      fade.cancelScheduledValues(now);
      fade.setValueAtTime(restart ? 0 : fade.value, now);
      fade.linearRampToValueAtTime(1, now + (restart ? 0.01 : 0.02));
    } else {
      // Declick (a 10 ms ramp from silence) only when playback starts or jumps; a live change must not dip the gain.
      scheduleFades(fade, now, input ?? this.position, this.duration, this.applied.speed, this.params.fadeInSec, this.params.fadeOutSec, 0.01, restart ? 0 : fade.value);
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
    if (!this.playing) { this.finishRamp(); return; }
    this.position = this.getPosition(); // read at the speed that was playing, then settle on the wanted one
    this.finishRamp();
    this.playing = false;
    const now = this.ctx.currentTime;
    const fade = this.graph.fadeGain.gain;
    fade.cancelScheduledValues(now);
    fade.setValueAtTime(fade.value, now);
    fade.linearRampToValueAtTime(0, now + 0.015);
    // Stop the node only after the 15 ms ramp, so pausing never clicks.
    setTimeout(() => { if (!this.playing && !this.disposed) this.send({ output: this.ctx.currentTime, active: false, input: this.position }); }, 25);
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
    else this.send({ output: this.ctx.currentTime, active: false, input: pos });
    this.onTime?.(pos);
  }

  /** `null` clears the loop. A loop plays [start, end) forever and ignores the fades. */
  setLoop(loop: { start: number; end: number } | null): void {
    this.loop = loop && loop.end - loop.start >= MIN_SELECTION_SEC ? loop : null;
    if (this.playing) this.schedulePlay(undefined);
  }

  setParams(params: EffectParams): void {
    const fadeChanged = params.fadeInSec !== this.params.fadeInSec || params.fadeOutSec !== this.params.fadeOutSec;
    if (this.playing) this.position = this.getPosition();
    this.params = params;
    this.graph.applyEffects(params, true);
    if (this.playing) {
      this.lastUpdateAt = performance.now();
      if (fadeChanged) this.schedulePlay(undefined);
      this.glideToParams();
    } else {
      this.finishRamp();
    }
  }

  /** Moves the playing pitch and speed to `params` in small steps, so a big jump (Reset, undo) glides instead of clicking. */
  private glideToParams(): void {
    if (this.rampTimer !== null) clearTimeout(this.rampTimer);
    this.rampTimer = null;
    const toward = (now: number, target: number, step: number) => (Math.abs(target - now) <= step ? target : now + Math.sign(target - now) * step);
    const stepOnce = () => {
      this.rampTimer = null;
      if (this.disposed || !this.playing) { this.finishRamp(); return; }
      const next = {
        speed: toward(this.applied.speed, this.params.speed, RAMP_SPEED),
        semitones: toward(this.applied.semitones, this.params.semitones, RAMP_SEMITONES),
      };
      if (next.speed === this.applied.speed && next.semitones === this.applied.semitones) return;
      this.position = this.getPosition(); // continue from here at the new speed
      this.lastUpdateAt = performance.now();
      this.applied = next;
      this.schedulePlay(undefined);
      if (next.speed !== this.params.speed || next.semitones !== this.params.semitones) this.rampTimer = setTimeout(stepOnce, RAMP_MS);
    };
    stepOnce();
  }

  /** Jumps straight to the wanted pitch and speed (used when nothing is playing, so there is nothing to click). */
  private finishRamp(): void {
    if (this.rampTimer !== null) clearTimeout(this.rampTimer);
    this.rampTimer = null;
    this.applied = { speed: this.params.speed, semitones: this.params.semitones };
  }

  /** Swaps in a new edited timeline (after trim / cut / undo / redo). */
  async replaceAudio(channels: Channels, keepPosition: number): Promise<void> {
    if (this.disposed) return;
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    await this.loadAudio(channels);
    this.position = Math.min(keepPosition, this.duration);
    this.onTime?.(this.position);
    if (wasPlaying) await this.play();
  }

  /** Frees the stretch node's copy of the audio before a memory-hungry export. */
  async releaseAudio(): Promise<void> {
    const wasPlaying = this.playing;
    this.pause();
    if (wasPlaying) this.onEnded?.(); // tell the UI playback stopped, or its button would stay on "Pause"
    await this.graph.stretch.dropBuffers();
  }

  dispose(): void {
    this.disposed = true;
    this.playing = false;
    if (this.rampTimer !== null) clearTimeout(this.rampTimer);
    this.graph.dispose();
    void this.ctx.close().catch(() => undefined);
  }
}
