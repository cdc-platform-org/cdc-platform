/**
 * The Audio Studio's state machine: opens a file, owns the edit history (undo / redo), the live player and the
 * selection, and exposes plain actions to the UI. Heavy audio lives in refs (never in React state); only small values
 * (duration, position, flags) re-render. Not here: the offline export (hooks/useStudioExport.ts) and all DSP (engine/).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { analyzeTrack, type TrackAnalysis } from '../engine/analysis';
import { DecodeError, decodeFile, type DecodeErrorCode } from '../engine/decode';
import { EngineStartError } from '../engine/initGuard';
import { computePeaks } from '../engine/peaks';
import { StudioPlayer } from '../engine/player';
import { History, buildWorkingChannels, cutSegments, mergeSegments, sliceSegments } from '../engine/project';
import { DEFAULT_PARAMS, DEFAULT_SAMPLE_RATE, FADE_MAX_SEC, type EffectParams, type ProjectState } from '../engine/types';
import { clamp } from '../engine/units';

export interface Selection { start: number; end: number }
/** ENGINE: the audio worklets did not start in this browser (nothing can be played); GENERIC: anything else. */
export type StudioErrorCode = DecodeErrorCode | 'GENERIC' | 'ENGINE';
export type SourceData = { channels: Float32Array[]; sampleRate: number };

const EMPTY_PROJECT: ProjectState = { segments: [], params: DEFAULT_PARAMS };
/** Slider drags of one setting inside this window are ONE undo step. */
const COALESCE_MS = 1200;
/** The state copy of the playhead refreshes at about 10 Hz; the waveform draws its own smooth playhead. */
const POSITION_STATE_MS = 90;

export function useAudioStudio() {
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [errorCode, setErrorCode] = useState<StudioErrorCode | null>(null);
  const [fileName, setFileName] = useState('');
  const [project, setProject] = useState<ProjectState>(EMPTY_PROJECT);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [duration, setDuration] = useState(0);
  const [peaks, setPeaks] = useState<Float32Array[]>([]);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [loop, setLoop] = useState(false);
  const [compare, setCompare] = useState(false);
  const [analysis, setAnalysis] = useState<TrackAnalysis | 'pending' | null>(null);
  /** The pitch / speed engine did not start in this browser: the editor works, only key and speed changes are off. */
  const [stretchUnavailable, setStretchUnavailable] = useState(false);

  const sourceRef = useRef<SourceData | null>(null);
  const workingRef = useRef<Float32Array[]>([]);
  const historyRef = useRef<History | null>(null);
  const playerRef = useRef<StudioPlayer | null>(null);
  const loadToken = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** Bumped whenever the open project is dropped (new file, unmount): audio swaps queued for the old one must not run. */
  const projectToken = useRef(0);
  const lastParamEdit = useRef<{ key: string; at: number } | null>(null);
  const lastPositionState = useRef(0);

  const sampleRate = () => sourceRef.current?.sampleRate ?? DEFAULT_SAMPLE_RATE;
  /** Audio swaps run one after another, so quick undo / redo presses cannot interleave. */
  const enqueue = (job: () => Promise<unknown>) => {
    const token = projectToken.current;
    const run = () => (token === projectToken.current ? job() : undefined);
    queue.current = queue.current.then(run, run);
  };

  const syncHistoryFlags = () => {
    const h = historyRef.current;
    setHistory({ canUndo: !!h?.canUndo, canRedo: !!h?.canRedo });
  };

  const rebuildWorking = useCallback(async (segments: ProjectState['segments'], keepPosition: number) => {
    const source = sourceRef.current;
    if (!source) return;
    workingRef.current = buildWorkingChannels(source.channels, segments);
    setDuration(workingRef.current[0].length / source.sampleRate);
    setPeaks(computePeaks(workingRef.current, source.sampleRate));
    await playerRef.current?.replaceAudio(workingRef.current, keepPosition);
  }, []);

  /** Records `next` in the history and brings the player and the UI to it. */
  const commit = (next: ProjectState, mode: 'push' | 'replace', keepPosition = playerRef.current?.getPosition() ?? 0) => {
    const h = historyRef.current;
    if (!h) return;
    const prev = h.current;
    if (mode === 'push') h.push(next); else h.replace(next);
    setProject(next);
    syncHistoryFlags();
    if (prev.segments !== next.segments) enqueue(() => rebuildWorking(next.segments, keepPosition));
    if (prev.params !== next.params) playerRef.current?.setParams(next.params);
  };

  const updateParams = (patch: Partial<EffectParams>, coalesceKey?: string) => {
    const h = historyRef.current;
    if (!h) return;
    const now = performance.now();
    const last = lastParamEdit.current;
    const merge = !!coalesceKey && !!last && last.key === coalesceKey && now - last.at < COALESCE_MS;
    lastParamEdit.current = coalesceKey ? { key: coalesceKey, at: now } : null;
    setCompare(false); // any edit goes back to the processed sound
    commit({ ...h.current, params: { ...h.current.params, ...patch } }, merge ? 'replace' : 'push');
  };

  const disposeAll = () => {
    projectToken.current += 1;
    queue.current = Promise.resolve(); // a swap still waiting on the disposed player must not block the next project
    playerRef.current?.dispose();
    playerRef.current = null;
    sourceRef.current = null;
    workingRef.current = [];
    historyRef.current = null;
    setReady(false);
    setPlaying(false);
    setPeaks([]);
    setSelection(null);
    setLoop(false);
    setCompare(false);
    setAnalysis(null);
    setProject(EMPTY_PROJECT);
    syncHistoryFlags();
  };

  const loadFile = useCallback(async (file: File) => {
    const token = ++loadToken.current;
    setBusy(true);
    setErrorCode(null);
    try {
      const decoded = await decodeFile(file);
      if (token !== loadToken.current) return;
      disposeAll();
      const source = { channels: decoded.channels, sampleRate: decoded.sampleRate };
      const initial: ProjectState = { segments: [{ start: 0, end: decoded.channels[0].length }], params: DEFAULT_PARAMS };
      const player = await StudioPlayer.create(source.channels, source.sampleRate, initial.params);
      if (token !== loadToken.current) { player.dispose(); return; }
      player.onTime = (t) => {
        const now = performance.now();
        if (now - lastPositionState.current >= POSITION_STATE_MS) { lastPositionState.current = now; setPosition(t); }
      };
      player.onEnded = () => setPlaying(false);
      sourceRef.current = source;
      workingRef.current = source.channels;
      historyRef.current = new History(initial);
      playerRef.current = player;
      setStretchUnavailable(!player.stretchAvailable);
      setFileName(file.name);
      setProject(initial);
      syncHistoryFlags();
      setDuration(decoded.durationSec);
      setPeaks(computePeaks(source.channels, source.sampleRate));
      setPosition(0);
      setReady(true);
      setAnalysis('pending');
      analyzeTrack(source.channels, source.sampleRate).then((result) => { if (token === loadToken.current) setAnalysis(result); }, () => { if (token === loadToken.current) setAnalysis(null); });
    } catch (err) {
      if (token === loadToken.current) setErrorCode(err instanceof DecodeError ? err.code : err instanceof EngineStartError ? 'ENGINE' : 'GENERIC');
    } finally {
      if (token === loadToken.current) setBusy(false);
    }
    // disposeAll only touches refs and stable setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- transport ----
  const togglePlay = useCallback(async () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isPlaying) { player.pause(); setPlaying(false); setPosition(player.getPosition()); return; }
    setPlaying(true);
    await player.play();
  }, []);
  const stop = useCallback(() => { playerRef.current?.stop(); setPlaying(false); setPosition(0); }, []);
  const seek = useCallback((seconds: number) => { playerRef.current?.seek(seconds); setPosition(clamp(seconds, 0, playerRef.current?.length ?? 0)); }, []);
  const nudge = useCallback((delta: number) => { const p = playerRef.current; if (p) seek(p.getPosition() + delta); }, [seek]);
  const getPosition = useCallback(() => playerRef.current?.getPosition() ?? 0, []);

  // ---- edits ----
  const applyRange = (kind: 'trim' | 'cut') => {
    const h = historyRef.current;
    if (!h || !selection) return;
    const from = Math.round(selection.start * sampleRate());
    const to = Math.round(selection.end * sampleRate());
    const segments = mergeSegments(kind === 'trim' ? sliceSegments(h.current.segments, from, to) : cutSegments(h.current.segments, from, to));
    if (!segments.length || to - from < 1) return; // never edit the track down to nothing
    lastParamEdit.current = null;
    commit({ ...h.current, segments }, 'push', kind === 'trim' ? 0 : selection.start);
    setSelection(null);
    setPosition(kind === 'trim' ? 0 : selection.start);
  };
  const trim = () => applyRange('trim');
  const cut = () => applyRange('cut');

  const travel = (direction: 'undo' | 'redo') => {
    const h = historyRef.current;
    if (!h || (direction === 'undo' ? !h.canUndo : !h.canRedo)) return;
    const prev = h.current;
    const next = direction === 'undo' ? h.undo() : h.redo();
    lastParamEdit.current = null;
    setProject(next);
    syncHistoryFlags();
    setCompare(false);
    if (prev.segments !== next.segments) { setSelection(null); enqueue(() => rebuildWorking(next.segments, playerRef.current?.getPosition() ?? 0)); }
    // After A/B compare the player holds the default params, so restore the project's even when they did not change.
    if (prev.params !== next.params || compare) playerRef.current?.setParams(next.params);
  };

  const setFade = (kind: 'fadeInSec' | 'fadeOutSec', value: number) => {
    const other = kind === 'fadeInSec' ? project.params.fadeOutSec : project.params.fadeInSec;
    updateParams({ [kind]: clamp(value, 0, Math.min(FADE_MAX_SEC, Math.max(0, duration - other))) }, kind);
  };

  const setCompareMode = (on: boolean) => {
    setCompare(on);
    playerRef.current?.setParams(on ? DEFAULT_PARAMS : historyRef.current?.current.params ?? DEFAULT_PARAMS);
  };

  // The loop plays the selection, or the whole track when nothing is selected.
  useEffect(() => {
    if (!ready) return;
    playerRef.current?.setLoop(loop ? selection ?? { start: 0, end: duration } : null);
  }, [loop, selection, duration, ready]);

  useEffect(() => () => { loadToken.current += 1; projectToken.current += 1; playerRef.current?.dispose(); }, []);

  // A plain object, rebuilt every render: the actions above close over the latest state, so none of them can go stale.
  return {
    busy, ready, errorCode, stretchUnavailable, fileName, project, ...history, duration, peaks, position, playing, selection, loop, compare, analysis,
    refs: { sourceRef, workingRef, playerRef },
    loadFile, togglePlay, stop, seek, nudge, getPosition, trim, cut, setSelection, setLoop, setCompare: setCompareMode, setFade,
    updateParams, undo: () => travel('undo'), redo: () => travel('redo'),
  };
}

export type AudioStudio = ReturnType<typeof useAudioStudio>;
