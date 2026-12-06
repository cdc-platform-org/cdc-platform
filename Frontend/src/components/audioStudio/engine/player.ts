/**
 * Live preview player: one AudioContext + the processing chain from graph.ts, fed with the edited timeline.
 * Two ways to make sound (the "voice"):
 *   bypass  - a plain AudioBufferSourceNode. Used whenever pitch is 0 semitones and speed 1.0x, so the original reaches the
 *             chain untouched (the stretcher always drifts ~1.5 cent, even at identity). This is the normal state.
 *   stretch - the Signalsmith Stretch node, used while pitch or speed is changed.
 * Only the voice in use holds a copy of the audio; the other copy is made when it is first needed and freed a few seconds
 * after the player has moved on (a 15 min stereo track is ~350 MB per copy). Changing voice restarts playback at the same
 * place with the usual 10 ms declick, which is inaudible next to the pitch change that causes it.
 * Position is on the edited timeline in seconds, corrected for the voice's own latency so the playhead (and a paused
 * position, Mark start, Cut) matches what you hear. Pitch and speed are changed while playing without a restart, gliding
 * to the new value in small steps so a slider drag or a Reset never clicks, stutters or jumps.
 * If the stretch engine did not start (graph.stretchUnavailable) the player is bypass-only: everything else works.
 * Not here: the edit list (project.ts), offline export (exporter.ts) and UI state (hooks/useAudioStudio.ts).
 */
import { isIdentityTone, type Tone } from './bypass';
import { createGraph, scheduleFades, type Graph } from './graph';
import { toStereo } from './project';
import { DEFAULT_PARAMS, MIN_SELECTION_SEC, type EffectParams } from './types';

type Channels = Float32Array[];
type Voice = 'bypass' | 'stretch';
type StretchChange = Parameters<NonNullable<Graph['stretch']>['schedule']>[0];

/** Largest change of one glide step (every RAMP_MS): the pitch moves by half a semitone, the speed by 0.1x. */
const RAMP_MS = 25;
const RAMP_SEMITONES = 0.5;
const RAMP_SPEED = 0.1;
/** How long the unused voice's copy of the audio is kept (so wiggling a slider through 0 does not reload it every time). */
const TRIM_AFTER_MS = 5000;
const BYPASS_TICK_MS = 30;
const IDENTITY: Tone = { semitones: 0, speed: 1 };

interface BypassRun {
  source: AudioBufferSourceNode;
  /** Audio-context time the source was started at, and the timeline position it started from. */
  startCtx: number;
  startPos: number;
}

export class StudioPlayer {
  onTime: ((seconds: number) => void) | null = null;
  onEnded: (() => void) | null = null;

  private graph!: Graph;
  private channels: Channels = [];
  private duration = 0;
  private position = 0;
  private lastUpdateAt = 0;
  private playing = false;
  private loop: { start: number; end: number } | null = null;
  private params: EffectParams = DEFAULT_PARAMS;
  /** Pitch and speed as they currently play: they glide towards the wanted values while playing. */
  private applied: Tone = IDENTITY;
  private voice: Voice = 'bypass';
  private bypassBuffer: AudioBuffer | null = null;
  private bypassRun: BypassRun | null = null;
  private bypassTimer: ReturnType<typeof setInterval> | null = null;
  /** Whether the stretch node holds the audio (or is about to: loads and drops are queued in order). */
  private stretchWanted = false;
  private bufferQueue: Promise<unknown> = Promise.resolve();
  private trimTimer: ReturnType<typeof setTimeout> | null = null;
  private pumping = false;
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
      // 'optional': when the stretch engine does not start in time the player carries on without it (bypass only).
      player.graph = await createGraph(ctx, true, 'optional');
      player.applied = player.tone();
      player.graph.output.connect(ctx.destination);
      player.graph.applyEffects(params, false);
      const stretch = player.graph.stretch;
      if (stretch) {
        const latency = await stretch.latency().catch(() => 0);
        player.latencySec = Number.isFinite(latency) && latency > 0 ? latency : 0;
        await stretch.setUpdateInterval(0.03, (t) => player.handleTime(t));
      }
      await player.loadAudio(channels);
      return player;
    } catch (err) {
      void ctx.close().catch(() => undefined); // a failed start (worklet did not load) must not leak a running context
      throw err;
    }
  }

  get isPlaying(): boolean { return this.playing; }
  get length(): number { return this.duration; }
  /** False when the pitch / speed engine did not start in this browser; everything else in the editor still works. */
  get stretchAvailable(): boolean { return this.graph.stretch !== null; }

  /** The pitch and speed the engine is asked for: identity when there is no engine to ask. */
  private tone(): Tone {
    return this.graph.stretch ? { semitones: this.params.semitones, speed: this.params.speed } : IDENTITY;
  }

  private wantVoice(): Voice {
    return isIdentityTone(this.applied) && isIdentityTone(this.tone()) ? 'bypass' : 'stretch';
  }

  /** Interpolated between the voice's ~30 ms updates, so the playhead moves smoothly. */
  getPosition(): number {
    if (!this.playing) return this.position;
    if (this.voice === 'bypass') return this.bypassPosition();
    const elapsed = (performance.now() - this.lastUpdateAt) / 1000;
    const pos = this.position + elapsed * this.applied.speed;
    return this.loop ? pos : Math.min(pos, this.duration);
  }

  private bypassPosition(): number {
    const run = this.bypassRun;
    if (!run) return this.position;
    // currentTime is the next block to be rendered: the sound you hear is one output latency behind it.
    const delay = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    let pos = run.startPos + Math.max(0, this.ctx.currentTime - delay - run.startCtx);
    const loop = this.loop;
    if (loop && run.startPos < loop.end && pos >= loop.end) pos = loop.start + ((pos - loop.start) % (loop.end - loop.start));
    return Math.min(pos, this.duration);
  }

  // ---- audio copies --------------------------------------------------------------------------------------------

  private async loadAudio(channels: Channels): Promise<void> {
    if (this.disposed) return;
    this.channels = channels;
    this.duration = channels[0].length / this.ctx.sampleRate;
    this.bypassBuffer = null;
    await this.setStretchLoaded(false); // the new timeline is loaded into whichever voice plays next
  }

  /** Loads or drops the stretch node's copy; every change goes through one queue so a drop never overtakes a load. */
  private setStretchLoaded(on: boolean): Promise<void> {
    const node = this.graph.stretch;
    if (!node) return Promise.resolve();
    if (this.stretchWanted !== on) {
      this.stretchWanted = on;
      const channels = this.channels;
      this.bufferQueue = this.bufferQueue
        .then(async () => {
          await node.dropBuffers();
          if (on) await node.addBuffers(toStereo(channels));
        })
        .catch(() => undefined);
    }
    return this.bufferQueue.then(() => undefined);
  }

  private ensureBypassBuffer(): AudioBuffer {
    if (!this.bypassBuffer) {
      const stereo = toStereo(this.channels);
      const buffer = this.ctx.createBuffer(2, stereo[0].length, this.ctx.sampleRate);
      stereo.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
      this.bypassBuffer = buffer;
    }
    return this.bypassBuffer;
  }

  /** Frees the copy of the voice that is not playing, a few seconds after the last change of voice. */
  private scheduleTrim(): void {
    if (this.trimTimer !== null) clearTimeout(this.trimTimer);
    this.trimTimer = setTimeout(() => {
      this.trimTimer = null;
      if (this.disposed) return;
      if (this.voice === 'bypass') void this.setStretchLoaded(false);
      else this.bypassBuffer = null;
    }, TRIM_AFTER_MS);
  }

  // ---- stretch voice -------------------------------------------------------------------------------------------

  /** Every change of the stretch node goes through here so the echo it posts back can be told from a real position report. */
  private send(change: StretchChange): void {
    const node = this.graph.stretch;
    if (!node) return;
    this.pendingSchedules += 1;
    void node.schedule(change).catch(() => undefined).finally(() => { this.pendingSchedules -= 1; });
  }

  private handleTime(t: number): void {
    if (this.disposed || !this.playing || this.voice !== 'stretch' || this.pendingSchedules > 0) return;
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

  // ---- bypass voice --------------------------------------------------------------------------------------------

  private startBypass(from: number): void {
    this.stopBypass();
    const source = this.ctx.createBufferSource();
    source.buffer = this.ensureBypassBuffer();
    source.connect(this.graph.bypassIn);
    const loop = this.loop;
    let offset = from;
    if (loop) {
      source.loop = true;
      source.loopStart = loop.start;
      source.loopEnd = loop.end;
      if (offset >= loop.end) offset = loop.start;
    }
    const startCtx = this.ctx.currentTime;
    source.onended = () => {
      if (this.bypassRun?.source === source && this.playing && !this.loop) this.finish();
    };
    source.start(startCtx, offset);
    this.bypassRun = { source, startCtx, startPos: offset };
    this.position = offset;
    this.lastUpdateAt = performance.now();
    this.bypassTimer = setInterval(() => this.tickBypass(), BYPASS_TICK_MS);
  }

  private stopBypass(): void {
    if (this.bypassTimer !== null) clearInterval(this.bypassTimer);
    this.bypassTimer = null;
    const run = this.bypassRun;
    this.bypassRun = null;
    if (!run) return;
    run.source.onended = null;
    try { run.source.stop(); } catch { /* already stopped */ }
    try { run.source.disconnect(); } catch { /* already gone */ }
  }

  private tickBypass(): void {
    if (this.disposed || !this.playing || this.voice !== 'bypass') return;
    const pos = this.bypassPosition();
    this.position = pos;
    this.lastUpdateAt = performance.now();
    this.onTime?.(pos);
    if (!this.loop && pos >= this.duration - 0.03) this.finish();
  }

  // ---- transport -----------------------------------------------------------------------------------------------

  private finish(): void {
    this.playing = false;
    this.position = this.duration;
    if (this.voice === 'bypass') this.stopBypass();
    else this.send({ output: this.ctx.currentTime, active: false });
    this.onTime?.(this.duration);
    this.onEnded?.();
  }

  /** `input` is where to (re)start; `undefined` keeps playing from the current place with new settings (no gain dip then). */
  private schedulePlay(input: number | undefined): void {
    if (this.voice === 'stretch') {
      const loop = this.loop;
      this.send({
        output: this.ctx.currentTime,
        active: true,
        ...(input === undefined ? {} : { input }),
        rate: this.applied.speed,
        semitones: this.applied.semitones,
        loopStart: loop ? loop.start : 0,
        loopEnd: loop ? loop.end : 0,
      });
    } else if (input !== undefined) {
      this.startBypass(input);
    }
    this.scheduleGain(input);
  }

  private scheduleGain(input: number | undefined): void {
    const now = this.ctx.currentTime;
    const fade = this.graph.fadeGain.gain;
    const restart = input !== undefined;
    if (this.loop) {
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
    const want = this.wantVoice();
    if (want === 'stretch') await this.setStretchLoaded(true);
    if (this.disposed) return;
    this.voice = want;
    this.playing = true;
    this.lastUpdateAt = performance.now();
    this.schedulePlay(this.position);
    this.scheduleTrim();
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
    // Stop the voice only after the 15 ms ramp, so pausing never clicks.
    setTimeout(() => {
      if (this.playing || this.disposed) return;
      if (this.voice === 'bypass') this.stopBypass();
      else this.send({ output: this.ctx.currentTime, active: false, input: this.position });
    }, 25);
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
    else if (this.voice === 'stretch') this.send({ output: this.ctx.currentTime, active: false, input: pos });
    this.onTime?.(pos);
  }

  /** `null` clears the loop. A loop plays [start, end) forever and ignores the fades. */
  setLoop(loop: { start: number; end: number } | null): void {
    const here = this.playing ? this.getPosition() : this.position;
    this.loop = loop && loop.end - loop.start >= MIN_SELECTION_SEC ? loop : null;
    if (!this.playing) return;
    // The bypass source takes its loop when it starts, so it is restarted where it is; the stretch node takes it live.
    if (this.voice === 'bypass') this.schedulePlay(here);
    else this.schedulePlay(undefined);
  }

  setParams(params: EffectParams): void {
    const fadeChanged = params.fadeInSec !== this.params.fadeInSec || params.fadeOutSec !== this.params.fadeOutSec;
    if (this.playing) this.position = this.getPosition();
    this.params = params;
    this.graph.applyEffects(params, true);
    if (this.playing) {
      this.lastUpdateAt = performance.now();
      if (fadeChanged) this.schedulePlay(undefined);
      void this.pump();
    } else {
      this.finishRamp();
    }
  }

  /**
   * Brings the playing voice and pitch / speed to what is asked for: first the right voice (loading the stretch copy when
   * the first change leaves identity, going back to the straight source when the glide ends on it), then small steps, so a
   * big jump (Reset, undo) glides instead of clicking. One pump runs at a time; it re-reads the wish after every wait.
   */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (!this.disposed && this.playing) {
        const target = this.tone();
        const want = this.wantVoice();
        if (want !== this.voice) { await this.changeVoice(want); continue; }
        if (this.voice === 'bypass') break; // identity: nothing to glide
        if (this.applied.speed === target.speed && this.applied.semitones === target.semitones) break;
        const toward = (now: number, goal: number, step: number) => (Math.abs(goal - now) <= step ? goal : now + Math.sign(goal - now) * step);
        this.position = this.getPosition(); // continue from here at the new speed
        this.lastUpdateAt = performance.now();
        this.applied = {
          speed: toward(this.applied.speed, target.speed, RAMP_SPEED),
          semitones: toward(this.applied.semitones, target.semitones, RAMP_SEMITONES),
        };
        this.schedulePlay(undefined);
        if (this.applied.speed !== target.speed || this.applied.semitones !== target.semitones) {
          await new Promise((resolve) => setTimeout(resolve, RAMP_MS));
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  /** Hands playback over to the other voice at the place it has reached (a restart with the 10 ms declick). */
  private async changeVoice(want: Voice): Promise<void> {
    if (want === 'stretch') {
      await this.setStretchLoaded(true); // the bypass voice keeps playing while the copy loads
      if (this.disposed || !this.playing) return;
      const pos = this.getPosition();
      this.stopBypass();
      this.voice = 'stretch';
      this.position = pos;
      this.lastUpdateAt = performance.now();
      this.schedulePlay(pos);
    } else {
      this.ensureBypassBuffer();
      if (this.disposed || !this.playing) return;
      const pos = this.getPosition();
      this.send({ output: this.ctx.currentTime, active: false });
      this.voice = 'bypass';
      this.position = pos;
      this.lastUpdateAt = performance.now();
      this.schedulePlay(pos);
    }
    this.scheduleTrim();
  }

  /** Jumps straight to the wanted pitch and speed (used when nothing is playing, so there is nothing to click). */
  private finishRamp(): void {
    this.applied = this.tone();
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

  /** Frees both voices' copies of the audio before a memory-hungry export (the next play loads what it needs again). */
  async releaseAudio(): Promise<void> {
    const wasPlaying = this.playing;
    this.pause();
    if (wasPlaying) this.onEnded?.(); // tell the UI playback stopped, or its button would stay on "Pause"
    this.bypassBuffer = null;
    await this.setStretchLoaded(false);
  }

  dispose(): void {
    this.disposed = true;
    this.playing = false;
    if (this.trimTimer !== null) clearTimeout(this.trimTimer);
    this.stopBypass();
    this.graph.dispose();
    void this.ctx.close().catch(() => undefined);
  }
}
