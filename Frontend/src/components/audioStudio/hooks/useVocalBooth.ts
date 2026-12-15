/**
 * State of the Vocal Booth: microphone, recording over the stem mixer's backing mix, one take, latency compensation,
 * vocal effects, preview and the combined mix export. The backing is whatever the stem mixer currently plays (its
 * solo / mute / volume state), so "Clean backing track" is one tap away. Everything runs on the mixer's AudioContext,
 * so the take and the backing share one clock. Nothing is uploaded.
 * Not here: the DSP (booth/), the mixer (stems/mixer.ts), the screen (booth/VocalBoothPanel.tsx).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { buildVocalChain, DEFAULT_FX, type VocalChain, type VocalFx } from '../booth/effects';
import { renderBoothMix } from '../booth/boothMix';
import { estimateLatencyMs, LATENCY_LIMITS, takeStartOnTimeline } from '../booth/latency';
import { listMicrophones, MicError, VocalRecorder, type MicErrorCode } from '../booth/recorder';
import { finishExport, type ExportResult } from '../engine/exporter';
import type { MixExportRequest } from './useMixExport';
import type { StemStudio } from './useStemStudio';

export type MicState = 'off' | 'asking' | 'on' | MicErrorCode;
export type BoothPhase = 'idle' | 'countdown' | 'recording' | 'previewing';
export type BoothError = 'NO_BACKING' | 'EMPTY_TAKE' | 'ENGINE';

export interface TakeInfo {
  durationSec: number;
  /** Where the take starts on the backing timeline before latency compensation. */
  rawStartSec: number;
}

export interface VocalBooth {
  mic: MicState;
  phase: BoothPhase;
  countdown: number;
  /** Microphone peak, 0..1, refreshed while recording or monitoring. */
  level: number;
  devices: MediaDeviceInfo[];
  deviceId: string;
  take: TakeInfo | null;
  fx: VocalFx;
  latencyMs: number;
  latencySource: 'estimated' | 'measured';
  offsetMs: number;
  monitor: boolean;
  countdownOn: boolean;
  measuring: boolean;
  measureFailed: boolean;
  error: BoothError | null;
  position: number;
  enableMic: (deviceId?: string) => Promise<void>;
  record: () => Promise<void>;
  stopRecording: () => Promise<void>;
  discardTake: () => void;
  togglePreview: () => Promise<void>;
  stopAll: () => void;
  measure: () => Promise<void>;
  setFx: (patch: Partial<VocalFx>) => void;
  setOffsetMs: (ms: number) => void;
  setMonitor: (on: boolean) => void;
  setCountdownOn: (on: boolean) => void;
  exportMix: (request: MixExportRequest) => Promise<ExportResult>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useVocalBooth(stems: StemStudio): VocalBooth {
  // `stems` is a new object on every render; callbacks read it through a ref so their identity (and the unmount cleanup
  // below, which must run only on unmount) stays stable.
  const stemsRef = useRef(stems);
  stemsRef.current = stems;
  const [mic, setMic] = useState<MicState>('off');
  const [phase, setPhase] = useState<BoothPhase>('idle');
  const [countdown, setCountdown] = useState(0);
  const [level, setLevel] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [take, setTake] = useState<TakeInfo | null>(null);
  const [fx, setFxState] = useState<VocalFx>(DEFAULT_FX);
  const [latencyMs, setLatencyMs] = useState(50);
  const [latencySource, setLatencySource] = useState<'estimated' | 'measured'>('estimated');
  const [offsetMs, setOffsetState] = useState(0);
  const [monitor, setMonitorState] = useState(false);
  const [countdownOn, setCountdownOn] = useState(true);
  const [measuring, setMeasuring] = useState(false);
  const [measureFailed, setMeasureFailed] = useState(false);
  const [error, setError] = useState<BoothError | null>(null);
  const [position, setPosition] = useState(0);

  const recorderRef = useRef<{ recorder: VocalRecorder; ctx: AudioContext } | null>(null);
  const takeRef = useRef<{ buffer: AudioBuffer; rawStartSec: number } | null>(null);
  const startRef = useRef<{ ctxTime: number; offset: number } | null>(null);
  const monitorChainRef = useRef<VocalChain | null>(null);
  const previewRef = useRef<{ source: AudioBufferSourceNode; chain: VocalChain } | null>(null);
  const fxRef = useRef(fx);
  fxRef.current = fx;
  const cancelCountdownRef = useRef(false);
  const phaseRef = useRef<BoothPhase>('idle');
  phaseRef.current = phase;
  const compensationMs = latencyMs + offsetMs;
  const compensationRef = useRef(compensationMs);
  compensationRef.current = compensationMs;

  const stopPreview = useCallback(() => {
    const preview = previewRef.current;
    if (!preview) return;
    previewRef.current = null;
    try { preview.source.stop(); } catch { /* not started */ }
    preview.source.disconnect();
    preview.chain.dispose();
    stemsRef.current.getMixer()?.pause();
  }, []);

  const closeRecorder = useCallback(() => {
    recorderRef.current?.recorder.dispose();
    recorderRef.current = null;
    monitorChainRef.current?.dispose();
    monitorChainRef.current = null;
    setMonitorState(false);
    setMic('off');
  }, []);

  useEffect(() => () => { stopPreview(); closeRecorder(); }, [stopPreview, closeRecorder]);

  // Live effect changes reach the monitor and a running preview.
  useEffect(() => {
    monitorChainRef.current?.update(fx);
    previewRef.current?.chain.update(fx);
  }, [fx]);

  // The meter and the time read-out while something is running.
  useEffect(() => {
    if (phase === 'idle') return undefined;
    const id = setInterval(() => setPosition(stemsRef.current.getMixer()?.getPosition() ?? 0), 100);
    return () => clearInterval(id);
  }, [phase]);

  const ensureRecorder = useCallback(async (wantedDevice?: string): Promise<VocalRecorder | null> => {
    const mixer = stemsRef.current.getMixer();
    if (!mixer) { setError('NO_BACKING'); return null; }
    const current = recorderRef.current;
    if (current && current.ctx === mixer.ctx && (!wantedDevice || current.recorder.deviceId === wantedDevice)) return current.recorder;
    closeRecorder();
    setMic('asking');
    try {
      const recorder = await VocalRecorder.open(mixer.ctx, wantedDevice);
      recorder.onLevel = (peak) => setLevel(Math.min(1, peak));
      recorderRef.current = { recorder, ctx: mixer.ctx };
      setMic('on');
      setDeviceId(recorder.deviceId ?? '');
      setDevices(await listMicrophones().catch(() => []));
      if (latencySource === 'estimated') {
        setLatencyMs(estimateLatencyMs({ baseLatency: mixer.ctx.baseLatency, outputLatency: mixer.ctx.outputLatency, inputLatency: recorder.inputLatencySec }));
      }
      return recorder;
    } catch (err) {
      setMic(err instanceof MicError ? err.code : 'FAILED');
      return null;
    }
  }, [closeRecorder, latencySource]);

  const enableMic = useCallback(async (wantedDevice?: string) => { await ensureRecorder(wantedDevice); }, [ensureRecorder]);

  const stopRecording = useCallback(async () => {
    cancelCountdownRef.current = true;
    const mixer = stemsRef.current.getMixer();
    const recorder = recorderRef.current?.recorder;
    if (phaseRef.current === 'countdown') { setCountdown(0); setPhase('idle'); return; }
    if (phaseRef.current !== 'recording' || !mixer || !recorder) return;
    mixer.pause();
    const captured = await recorder.stop();
    setPhase('idle');
    setLevel(0);
    const start = startRef.current;
    if (!captured || !start) { setError('EMPTY_TAKE'); return; }
    const buffer = mixer.ctx.createBuffer(1, captured.samples.length, mixer.ctx.sampleRate);
    buffer.copyToChannel(captured.samples as Float32Array<ArrayBuffer>, 0);
    // Raw placement: no compensation yet, so the offset sliders stay adjustable afterwards.
    const rawStartSec = takeStartOnTimeline(start.offset, start.ctxTime, captured.firstFrameTime, 0);
    takeRef.current = { buffer, rawStartSec };
    setTake({ durationSec: buffer.duration, rawStartSec });
  }, []);

  const record = useCallback(async () => {
    setError(null);
    const mixer = stemsRef.current.getMixer();
    if (!mixer || stemsRef.current.status !== 'ready') { setError('NO_BACKING'); return; }
    const recorder = await ensureRecorder();
    if (!recorder) return;
    stopPreview();
    mixer.pause();
    cancelCountdownRef.current = false;
    if (countdownOn) {
      setPhase('countdown');
      for (let n = 3; n >= 1; n -= 1) {
        setCountdown(n);
        await sleep(1000);
        if (cancelCountdownRef.current) { setCountdown(0); return; }
      }
      setCountdown(0);
    }
    try {
      await mixer.play();
    } catch {
      setPhase('idle');
      setError('ENGINE');
      return;
    }
    const start = mixer.lastStart;
    if (!start) { setPhase('idle'); setError('ENGINE'); return; }
    startRef.current = start;
    recorder.start(start.ctxTime);
    setPhase('recording');
  }, [ensureRecorder, stopPreview, countdownOn]);

  // The song ends: the recording ends with it.
  useEffect(() => {
    if (phase !== 'recording' && phase !== 'previewing') return undefined;
    const id = setInterval(() => {
      const mixer = stemsRef.current.getMixer();
      if (mixer && !mixer.isPlaying) {
        if (phaseRef.current === 'recording') void stopRecording();
        else { stopPreview(); setPhase('idle'); }
      }
    }, 150);
    return () => clearInterval(id);
  }, [phase, stopRecording, stopPreview]);

  const togglePreview = useCallback(async () => {
    if (previewRef.current) { stopPreview(); setPhase('idle'); return; }
    const mixer = stemsRef.current.getMixer();
    const recorded = takeRef.current;
    if (!mixer || !recorded) return;
    const placed = recorded.rawStartSec - compensationRef.current / 1000;
    mixer.seek(Math.max(0, placed - 1)); // start a second before the voice comes in
    try { await mixer.play(); } catch { setError('ENGINE'); return; }
    const start = mixer.lastStart;
    if (!start) return;
    const source = mixer.ctx.createBufferSource();
    source.buffer = recorded.buffer;
    const chain = buildVocalChain(mixer.ctx);
    chain.update(fxRef.current);
    source.connect(chain.input);
    chain.output.connect(mixer.output);
    const delta = placed - start.offset;
    if (delta >= 0) source.start(start.ctxTime + delta); else source.start(start.ctxTime, -delta);
    previewRef.current = { source, chain };
    setPhase('previewing');
  }, [stopPreview]);

  const stopAll = useCallback(() => {
    cancelCountdownRef.current = true;
    if (phaseRef.current === 'recording') void stopRecording();
    stopPreview();
    setCountdown(0);
    setPhase((p) => (p === 'recording' ? p : 'idle'));
  }, [stopRecording, stopPreview]);

  const discardTake = useCallback(() => {
    stopPreview();
    takeRef.current = null;
    setTake(null);
    setPhase('idle');
  }, [stopPreview]);

  const measure = useCallback(async () => {
    const recorder = await ensureRecorder();
    if (!recorder) return;
    setMeasuring(true);
    setMeasureFailed(false);
    try {
      const ms = await recorder.measureLatency();
      if (ms === null) setMeasureFailed(true);
      else { setLatencyMs(ms); setLatencySource('measured'); }
    } finally {
      setMeasuring(false);
    }
  }, [ensureRecorder]);

  const setMonitor = useCallback((on: boolean) => {
    const mixer = stemsRef.current.getMixer();
    const recorder = recorderRef.current?.recorder;
    if (!recorder || !mixer) return;
    monitorChainRef.current?.dispose();
    monitorChainRef.current = null;
    if (on) {
      const chain = buildVocalChain(mixer.ctx);
      chain.update(fxRef.current);
      monitorChainRef.current = chain;
      recorder.setMonitor(chain);
    } else {
      recorder.setMonitor(null);
    }
    setMonitorState(on);
  }, []);

  const exportMix: VocalBooth['exportMix'] = useCallback(async (request) => {
    const recorded = takeRef.current;
    const sources = stemsRef.current.getBuffers();
    if (!recorded || sources.length === 0) throw new Error('There is nothing to export.');
    request.onProgress('render', null);
    const placed = recorded.rawStartSec - compensationRef.current / 1000;
    const rendered = await renderBoothMix(sources, stemsRef.current.mix, stemsRef.current.sampleRate, { buffer: recorded.buffer, startSec: placed }, fxRef.current);
    if (request.signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    return finishExport(rendered, {
      sampleRate: rendered.sampleRate, limiter: true, format: request.format, wavBits: request.wavBits, mp3Kbps: request.mp3Kbps,
      normalizeLufs: request.normalizeLufs, onProgress: request.onProgress, signal: request.signal,
    });
  }, []);

  return {
    mic, phase, countdown, level, devices, deviceId, take, fx, latencyMs, latencySource, offsetMs, monitor, countdownOn, measuring, measureFailed, error, position,
    enableMic, record, stopRecording, discardTake, togglePreview, stopAll, measure,
    setFx: (patch) => setFxState((current) => ({ ...current, ...patch })),
    setOffsetMs: (ms) => setOffsetState(Math.min(LATENCY_LIMITS.offsetMaxMs, Math.max(LATENCY_LIMITS.offsetMinMs, Math.round(ms)))),
    setMonitor, setCountdownOn, exportMix,
  };
}
