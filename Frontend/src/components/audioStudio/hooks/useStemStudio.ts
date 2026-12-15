/**
 * State of the Pro Stem mixer: loading stems, the mix (solo / mute / volume / pan), the key + speed that are rendered
 * into the stems (stem-aware: drums never change pitch), transport and the mix export.
 * The engine is in stems/ (mixer.ts, variants.ts, mixRender.ts); this hook owns the AudioContext lifetime and keeps the UI
 * state small. Key and speed changes are applied after a short pause in dragging (a re-render takes a few seconds) with
 * playback paused meanwhile, so the stems always stay sample-locked.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeChords } from '../engine/chordAnalysis';
import type { ChordAnalysis } from '../engine/chords';
import { DecodeError, decodeFile } from '../engine/decode';
import { StretchUnavailableError } from '../engine/initGuard';
import { finishExport, type ExportResult } from '../engine/exporter';
import { computePeaks } from '../engine/peaks';
import type { MixExportRequest } from './useMixExport';
import { loadStems, maxStemSeconds, StemImportError } from '../stems/import';
import { StemMixer } from '../stems/mixer';
import { songNameOf } from '../stems/stemNames';
import { renderStemMix } from '../stems/mixRender';
import { applyPreset, type PresetId } from '../stems/presets';
import { defaultMix, isHarmonic, TRACK_KEYS, type MixState, type TrackKey, type TrackMix } from '../stems/types';
import { toAudioBuffer } from '../engine/project';
import { IDENTITY, renderVariant, sameSpec, specFor, type PitchSpeed } from '../stems/variants';

export type StemStatus = 'empty' | 'loading' | 'ready' | 'rendering';
export type StemErrorCode = DecodeError['code'] | StemImportError['code'] | 'ENGINE' | 'RENDER' | 'EXPORT';

/** How long the key / speed controls must rest before the stems are re-rendered. */
const APPLY_DELAY_MS = 600;

interface TrackSlot {
  file: File;
  buffer: AudioBuffer;
  /** The key / speed this buffer was rendered for. */
  spec: PitchSpeed;
}

export interface StemStudio {
  status: StemStatus;
  errorCode: StemErrorCode | null;
  /** The key / speed engine did not start in this browser: the mixer works, only key and speed changes are off. */
  stretchUnavailable: boolean;
  progress: { done: number; total: number } | null;
  available: TrackKey[];
  mix: MixState;
  /** What the sliders ask for; `applied` is what the stems currently are. */
  requested: PitchSpeed;
  applied: PitchSpeed;
  peaks: Partial<Record<TrackKey, Float32Array>>;
  duration: number;
  position: number;
  playing: boolean;
  sampleRate: number;
  /** Chords recognised from the harmonic stems (original key and speed); null until analysed or when none were found. */
  chords: ChordAnalysis | null;
  chordsAnalyzing: boolean;
  /** Project name for exported files, from the first stem's file name. */
  songName: string;
  /** The stem buffers currently loaded (for the chord detector, karaoke and the Vocal Booth). */
  getBuffers: () => Array<{ key: TrackKey; buffer: AudioBuffer }>;
  /**
   * The stems as the files were (original key and speed), whatever the sliders have done to the loaded buffers: the AI lyrics
   * timing needs the song's own timeline. A stem that is still original is returned as is; a changed one is decoded again from
   * its file (one at a time, so memory is not doubled). `keys` limits which stems are fetched.
   */
  getOriginalBuffers: (keys?: readonly TrackKey[]) => Promise<Array<{ key: TrackKey; buffer: AudioBuffer }>>;
  getMixer: () => StemMixer | null;
  getPosition: () => number;
  load: (assignments: Array<{ key: TrackKey; file: File }>) => Promise<boolean>;
  clear: () => void;
  patchTrack: (key: TrackKey, patch: Partial<TrackMix>) => void;
  setMix: (mix: MixState) => void;
  preset: (id: PresetId) => void;
  setRequested: (patch: Partial<PitchSpeed>) => void;
  togglePlay: () => void;
  stop: () => void;
  seek: (seconds: number) => void;
  exportMix: (opts: MixExportRequest) => Promise<ExportResult>;
  /** The audible mix as one stereo buffer, at the current key and speed (the karaoke video's soundtrack); null when nothing is loaded. */
  renderMixBuffer: () => Promise<AudioBuffer | null>;
}

export function useStemStudio(): StemStudio {
  const [status, setStatus] = useState<StemStatus>('empty');
  const [errorCode, setErrorCode] = useState<StemErrorCode | null>(null);
  const [progress, setProgress] = useState<StemStudio['progress']>(null);
  const [available, setAvailable] = useState<TrackKey[]>([]);
  const [mix, setMixState] = useState<MixState>(defaultMix);
  const [requested, setRequestedState] = useState<PitchSpeed>(IDENTITY);
  const [stretchUnavailable, setStretchUnavailable] = useState(false);
  const [applied, setApplied] = useState<PitchSpeed>(IDENTITY);
  const [peaks, setPeaks] = useState<StemStudio['peaks']>({});
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sampleRate, setSampleRate] = useState(48000);
  const [songName, setSongName] = useState('stems');
  const [chords, setChords] = useState<ChordAnalysis | null>(null);
  const [chordsAnalyzing, setChordsAnalyzing] = useState(false);

  const mixerRef = useRef<StemMixer | null>(null);
  const slotsRef = useRef(new Map<TrackKey, TrackSlot>());
  const generationRef = useRef(0);
  const applyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeRef = useRef(false);
  const appliedRef = useRef<PitchSpeed>(IDENTITY);
  const requestedRef = useRef<PitchSpeed>(IDENTITY);
  const mixRef = useRef<MixState>(mix);
  mixRef.current = mix;

  const teardown = useCallback(() => {
    generationRef.current += 1;
    if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
    mixerRef.current?.dispose();
    mixerRef.current = null;
    slotsRef.current.clear();
  }, []);
  useEffect(() => teardown, [teardown]);

  const refreshPeaks = useCallback(() => {
    const next: StemStudio['peaks'] = {};
    for (const [key, slot] of slotsRef.current) {
      next[key] = computePeaks(Array.from({ length: slot.buffer.numberOfChannels }, (_, c) => slot.buffer.getChannelData(c)), slot.buffer.sampleRate)[0];
    }
    setPeaks(next);
    setDuration(mixerRef.current?.duration ?? 0);
  }, []);

  const clear = useCallback(() => {
    teardown();
    setStatus('empty');
    setAvailable([]);
    setPeaks({});
    setDuration(0);
    setPosition(0);
    setPlaying(false);
    setProgress(null);
    setErrorCode(null);
    setMixState(defaultMix());
    setRequestedState(IDENTITY);
    setApplied(IDENTITY);
    setChords(null);
    setChordsAnalyzing(false);
    appliedRef.current = IDENTITY;
    requestedRef.current = IDENTITY;
  }, [teardown]);

  const load: StemStudio['load'] = useCallback(async (assignments) => {
    teardown();
    const generation = generationRef.current;
    setErrorCode(null);
    setStatus('loading');
    setProgress({ done: 0, total: assignments.length });
    try {
      const stems = await loadStems(assignments, (done, total) => { if (generationRef.current === generation) setProgress({ done, total }); });
      if (generationRef.current !== generation) return false; // a newer load or clear() superseded this one
      const rate = stems[0].sampleRate;
      const mixer = await StemMixer.create(rate);
      if (generationRef.current !== generation) { mixer.dispose(); return false; }
      mixer.onEnded = () => setPlaying(false);
      mixerRef.current = mixer;
      slotsRef.current = new Map(stems.map((s) => [s.key, { file: s.file, buffer: toAudioBuffer(s.channels, s.sampleRate), spec: IDENTITY }]));
      for (const [key, slot] of slotsRef.current) mixer.setTrackBuffer(key, slot.buffer);
      mixer.setMix(mixRef.current);
      setSampleRate(rate);
      setSongName(songNameOf(assignments[0].file.name));
      // Chords come from the harmonic stems without voices (they blur the chroma); a song with only voices or drums gets a best-effort mix.
      const chordStems = stems.filter((s) => isHarmonic(s.key) && s.key !== 'leadVocals' && s.key !== 'backingVocals');
      const source = chordStems.length > 0 ? chordStems : stems.filter((s) => s.key !== 'drums');
      setChords(null);
      setChordsAnalyzing(source.length > 0);
      void analyzeChords(source.map((s) => ({ channels: s.channels, sampleRate: s.sampleRate }))).then((analysis) => {
        if (generationRef.current === generation) { setChords(analysis); setChordsAnalyzing(false); }
      });
      setAvailable(TRACK_KEYS.filter((key) => slotsRef.current.has(key)));
      setApplied(IDENTITY);
      appliedRef.current = IDENTITY;
      setRequestedState(IDENTITY);
      requestedRef.current = IDENTITY;
      setPlaying(false);
      setPosition(0);
      refreshPeaks();
      setStatus('ready');
      setProgress(null);
      return true;
    } catch (err) {
      if (generationRef.current !== generation) return false;
      teardown();
      setErrorCode(err instanceof DecodeError || err instanceof StemImportError ? err.code : 'ENGINE');
      setStatus('empty');
      setProgress(null);
      return false;
    }
  }, [refreshPeaks, teardown]);

  useEffect(() => { mixerRef.current?.setMix(mix); }, [mix]);

  // Position read-out: 10 times a second is plenty for a text label; the playhead line reads getPosition() every frame.
  useEffect(() => {
    if (!playing) return undefined;
    const id = setInterval(() => setPosition(mixerRef.current?.getPosition() ?? 0), 100);
    return () => clearInterval(id);
  }, [playing]);

  /** Re-renders every stem whose variant differs from `want`, one at a time with playback paused, then resumes. */
  const renderAll = useCallback(async (want: PitchSpeed) => {
    const mixer = mixerRef.current;
    if (!mixer) return;
    const generation = (generationRef.current += 1);
    // A render that a newer one replaces never resumed playback: the newer render carries that wish on.
    resumeRef.current = resumeRef.current || mixer.isPlaying;
    const before = appliedRef.current;
    const heard = mixer.getPosition();
    mixer.pause();
    setPlaying(false);
    setStatus('rendering');
    setErrorCode(null);
    const keys = [...slotsRef.current.keys()];
    const todo = keys.filter((key) => !sameSpec(slotsRef.current.get(key)!.spec, specFor(key, want)));
    try {
      for (const [index, key] of todo.entries()) {
        setProgress({ done: index, total: todo.length });
        const slot = slotsRef.current.get(key)!;
        const spec = specFor(key, want);
        const decoded = await decodeFile(slot.file, maxStemSeconds());
        if (generationRef.current !== generation) return; // a newer request took over; it renders from the files again
        const buffer = await renderVariant(decoded.channels, decoded.sampleRate, key, spec);
        if (generationRef.current !== generation) return;
        slot.buffer = buffer;
        slot.spec = spec;
        mixer.setTrackBuffer(key, buffer);
      }
      appliedRef.current = want;
      setApplied(want);
      refreshPeaks();
      // The timeline is stretched by 1/speed: the same musical moment is at position * (old speed / new speed).
      mixer.seek(heard * (before.speed / want.speed));
      setPosition(mixer.getPosition());
      setStatus('ready');
      setProgress(null);
      const resume = resumeRef.current;
      resumeRef.current = false;
      if (resume) { await mixer.play(); setPlaying(true); }
    } catch (err) {
      if (generationRef.current !== generation) return;
      if (err instanceof StretchUnavailableError) {
        // The key / speed engine did not start: say so, switch the two sliders off and put the stems back to the original.
        setStretchUnavailable(true);
        requestedRef.current = IDENTITY;
        setRequestedState(IDENTITY);
        void renderAll(IDENTITY);
        return;
      }
      setErrorCode('RENDER');
      setStatus('ready');
      setProgress(null);
    }
  }, [refreshPeaks]);

  const setRequested: StemStudio['setRequested'] = useCallback((patch) => {
    const next = { ...requestedRef.current, ...patch };
    requestedRef.current = next;
    setRequestedState(next);
    if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
    applyTimerRef.current = setTimeout(() => {
      // Compare with what each stem really is (a cancelled render can leave some stems on the old key), not with the last full render.
      const stale = [...slotsRef.current].some(([key, slot]) => !sameSpec(slot.spec, specFor(key, next)));
      if (stale) void renderAll(next);
    }, APPLY_DELAY_MS);
  }, [renderAll]);

  const togglePlay = useCallback(() => {
    const mixer = mixerRef.current;
    if (!mixer || status !== 'ready') return;
    if (mixer.isPlaying) { mixer.pause(); setPlaying(false); setPosition(mixer.getPosition()); return; }
    void mixer.play().then(() => setPlaying(true)).catch(() => setErrorCode('ENGINE'));
  }, [status]);

  const stop = useCallback(() => {
    mixerRef.current?.stop();
    setPlaying(false);
    setPosition(0);
  }, []);

  const seek = useCallback((seconds: number) => {
    mixerRef.current?.seek(seconds);
    setPosition(mixerRef.current?.getPosition() ?? 0);
  }, []);

  const patchTrack = useCallback((key: TrackKey, patch: Partial<TrackMix>) => {
    setMixState((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
  }, []);

  const preset = useCallback((id: PresetId) => {
    setMixState((current) => applyPreset(current, id, TRACK_KEYS.filter((key) => slotsRef.current.has(key))));
  }, []);

  const renderMixBuffer: StemStudio['renderMixBuffer'] = useCallback(async () => {
    const sources = [...slotsRef.current.entries()].map(([key, slot]) => ({ key, buffer: slot.buffer }));
    if (sources.length === 0) return null;
    return renderStemMix(sources, mixRef.current, mixerRef.current?.sampleRate ?? sources[0].buffer.sampleRate);
  }, []);

  const exportMix: StemStudio['exportMix'] = useCallback(async (opts) => {
    const sources = [...slotsRef.current.entries()].map(([key, slot]) => ({ key, buffer: slot.buffer }));
    if (sources.length === 0) throw new Error('There is nothing to export.');
    opts.onProgress('render', null);
    const rendered = await renderStemMix(sources, mixRef.current, mixerRef.current?.sampleRate ?? sources[0].buffer.sampleRate);
    if (opts.signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
    return finishExport(rendered, {
      sampleRate: rendered.sampleRate, limiter: true, format: opts.format, wavBits: opts.wavBits, mp3Kbps: opts.mp3Kbps,
      normalizeLufs: opts.normalizeLufs, onProgress: opts.onProgress, signal: opts.signal,
    });
  }, []);

  const getOriginalBuffers: StemStudio['getOriginalBuffers'] = useCallback(async (keys) => {
    const out: Array<{ key: TrackKey; buffer: AudioBuffer }> = [];
    for (const [key, slot] of [...slotsRef.current.entries()]) {
      if (keys && !keys.includes(key)) continue;
      if (sameSpec(slot.spec, IDENTITY)) { out.push({ key, buffer: slot.buffer }); continue; }
      const decoded = await decodeFile(slot.file, maxStemSeconds());
      if (slotsRef.current.get(key) !== slot) return []; // other stems were loaded while this was decoding
      out.push({ key, buffer: toAudioBuffer(decoded.channels, decoded.sampleRate) });
    }
    return out;
  }, []);

  return {
    status, errorCode, stretchUnavailable, progress, available, mix, requested, applied, peaks, duration, position, playing, sampleRate, songName, chords, chordsAnalyzing,
    getBuffers: () => [...slotsRef.current.entries()].map(([key, slot]) => ({ key, buffer: slot.buffer })),
    getOriginalBuffers: getOriginalBuffers,
    getMixer: () => mixerRef.current,
    getPosition: () => mixerRef.current?.getPosition() ?? 0,
    load, clear, patchTrack, setMix: setMixState, preset, setRequested, togglePlay, stop, seek, exportMix, renderMixBuffer,
  };
}
