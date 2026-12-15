/**
 * Microphone recording on the mixer's own AudioContext: getUserMedia (no echo cancellation, noise suppression or auto
 * gain, which would colour a sung take) -> a recorder worklet that stamps the first sample with its context frame ->
 * the page. Sharing the context clock with the backing track is what makes latency compensation exact.
 * Also: an optional live monitor (hear yourself through the effects; headphones only) and a loop-back latency measurement.
 * Not here: the effects (effects.ts), where the take goes on the timeline (latency.ts), the UI state (hooks/useVocalBooth.ts).
 */
import { measureLoopbackMs } from './latency';
import type { VocalChain } from './effects';

const WORKLET_URL = '/audio-worklets/recorder.worklet.js';
const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

function loadRecorderWorklet(ctx: BaseAudioContext): Promise<void> {
  let promise = loaded.get(ctx);
  if (!promise) {
    promise = ctx.audioWorklet.addModule(WORKLET_URL);
    loaded.set(ctx, promise);
    promise.catch(() => loaded.delete(ctx));
  }
  return promise;
}

export type MicErrorCode = 'DENIED' | 'NO_DEVICE' | 'FAILED';

export class MicError extends Error {
  constructor(readonly code: MicErrorCode, message: string) {
    super(message);
    this.name = 'MicError';
  }
}

export interface Take {
  samples: Float32Array;
  /** Context time (seconds) of the first recorded sample. */
  firstFrameTime: number;
}

export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'audioinput');
}

export class VocalRecorder {
  onLevel: ((peak: number) => void) | null = null;

  private readonly chunks: Float32Array[] = [];
  private firstFrame = -1;
  private stopWaiter: (() => void) | null = null;
  private monitor: { chain: VocalChain; gain: GainNode } | null = null;
  private recording = false;

  private constructor(
    private readonly ctx: AudioContext,
    private readonly stream: MediaStream,
    private readonly source: MediaStreamAudioSourceNode,
    private readonly node: AudioWorkletNode,
  ) {
    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data as { type: string; first?: number; samples?: Float32Array; peak?: number };
      if (data.type === 'chunk' && data.samples) {
        if (this.firstFrame < 0 && typeof data.first === 'number') this.firstFrame = data.first;
        if (this.recording) this.chunks.push(data.samples);
        this.onLevel?.(data.peak ?? 0);
      } else if (data.type === 'stopped') {
        this.stopWaiter?.();
        this.stopWaiter = null;
      }
    };
  }

  static async open(ctx: AudioContext, deviceId?: string): Promise<VocalRecorder> {
    if (!navigator.mediaDevices?.getUserMedia) throw new MicError('FAILED', 'This browser cannot use a microphone.');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
      });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new MicError('DENIED', 'Microphone access was refused.');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new MicError('NO_DEVICE', 'No microphone was found.');
      throw new MicError('FAILED', 'The microphone could not be opened.');
    }
    try {
      await loadRecorderWorklet(ctx);
      const source = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, 'cdc-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const silent = ctx.createGain(); // keeps the worklet pulled by the graph without sending anything to the speakers
      silent.gain.value = 0;
      source.connect(node);
      node.connect(silent);
      silent.connect(ctx.destination);
      return new VocalRecorder(ctx, stream, source, node);
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());
      throw err instanceof MicError ? err : new MicError('FAILED', 'The recorder could not start.');
    }
  }

  /** The input latency the browser reports for this microphone, seconds (Chrome only), or undefined. */
  get inputLatencySec(): number | undefined {
    const latency = (this.stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number }).latency;
    return typeof latency === 'number' && latency > 0 ? latency : undefined;
  }

  get deviceId(): string | undefined {
    return this.stream.getAudioTracks()[0]?.getSettings().deviceId;
  }

  /** Starts capturing at context time `when` (the time the backing track was scheduled for). */
  start(when: number): void {
    this.chunks.length = 0;
    this.firstFrame = -1;
    this.recording = true;
    this.node.port.postMessage({ type: 'start', frame: Math.round(when * this.ctx.sampleRate) });
  }

  /** Stops, waits for the last chunk and returns the take (null when nothing was captured). */
  async stop(): Promise<Take | null> {
    if (!this.recording) return null;
    const done = new Promise<void>((resolve) => { this.stopWaiter = resolve; });
    this.node.port.postMessage({ type: 'stop' });
    await Promise.race([done, new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
    this.recording = false;
    const length = this.chunks.reduce((sum, c) => sum + c.length, 0);
    if (length === 0 || this.firstFrame < 0) return null;
    const samples = new Float32Array(length);
    let at = 0;
    for (const chunk of this.chunks) { samples.set(chunk, at); at += chunk.length; }
    this.chunks.length = 0;
    return { samples, firstFrameTime: this.firstFrame / this.ctx.sampleRate };
  }

  /** Hear yourself through `chain` (headphones only: through speakers the microphone would pick it up again). */
  setMonitor(chain: VocalChain | null): void {
    if (this.monitor) {
      try { this.source.disconnect(this.monitor.chain.input); this.monitor.chain.output.disconnect(this.monitor.gain); this.monitor.gain.disconnect(); } catch { /* already gone */ }
      this.monitor = null;
    }
    if (!chain) return;
    const gain = this.ctx.createGain();
    gain.gain.value = 1;
    this.source.connect(chain.input);
    chain.output.connect(gain);
    gain.connect(this.ctx.destination);
    this.monitor = { chain, gain };
  }

  /**
   * Round-trip latency by loop-back: plays four short clicks out of the speakers and records them with the microphone.
   * Returns the median delay in ms, or null when the microphone could not hear the clicks (headphones, muted speakers).
   */
  async measureLatency(): Promise<number | null> {
    const sr = this.ctx.sampleRate;
    await this.ctx.resume();
    const when = this.ctx.currentTime + 0.2;
    const clicks = [0.3, 0.8, 1.3, 1.8];
    const click = this.ctx.createBuffer(1, Math.floor(sr * 0.01), sr);
    const data = click.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.sin((2 * Math.PI * 1800 * i) / sr) * (1 - i / data.length);
    this.start(when);
    for (const t of clicks) {
      const source = this.ctx.createBufferSource();
      source.buffer = click;
      source.connect(this.ctx.destination);
      source.start(when + t);
    }
    await new Promise((resolve) => setTimeout(resolve, 2600));
    const take = await this.stop();
    if (!take) return null;
    // The recording starts at `when`, so click times are relative to it.
    return measureLoopbackMs(take.samples, sr, clicks);
  }

  dispose(): void {
    this.setMonitor(null);
    try { this.source.disconnect(); this.node.disconnect(); } catch { /* already gone */ }
    this.stream.getTracks().forEach((track) => track.stop());
  }
}
