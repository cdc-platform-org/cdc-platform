/**
 * Export state for the Audio Studio: format choices, the running render (with stage + progress + cancel) and the result
 * numbers. While rendering, the preview player gives back its copy of the audio (memory), and takes it again afterwards.
 * Not here: the render itself (engine/exporter.ts) and the editing state (hooks/useAudioStudio.ts).
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { exportFileName, saveBytes } from '../engine/download';
import { exportAudio, type ExportStage, type ExportStats } from '../engine/exporter';
import type { StudioPlayer } from '../engine/player';
import type { EffectParams, ExportFormat, Mp3Bitrate, Segment, WavBits } from '../engine/types';
import type { SourceData } from './useAudioStudio';

export interface ExportSettings {
  format: ExportFormat;
  wavBits: WavBits;
  mp3Kbps: Mp3Bitrate;
  /** Target loudness in LUFS, or `null` for "keep the level". */
  normalizeLufs: number | null;
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = { format: 'wav', wavBits: 16, mp3Kbps: 192, normalizeLufs: null };

export interface ExportRun {
  running: boolean;
  stage: ExportStage | null;
  /** 0..1 while encoding, `null` while a stage has no measurable progress. */
  fraction: number | null;
  error: 'FAILED' | null;
  stats: ExportStats | null;
  fileName: string | null;
}

const IDLE: ExportRun = { running: false, stage: null, fraction: null, error: null, stats: null, fileName: null };

interface Inputs {
  sourceRef: MutableRefObject<SourceData | null>;
  workingRef: MutableRefObject<Float32Array[]>;
  playerRef: MutableRefObject<StudioPlayer | null>;
  fileName: string;
  segments: Segment[];
  params: EffectParams;
}

export function useStudioExport({ sourceRef, workingRef, playerRef, fileName, segments, params }: Inputs) {
  const [settings, setSettings] = useState<ExportSettings>(DEFAULT_EXPORT_SETTINGS);
  const [run, setRun] = useState<ExportRun>(IDLE);
  const controller = useRef<AbortController | null>(null);

  const start = useCallback(async () => {
    const source = sourceRef.current;
    if (!source || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    const player = playerRef.current;
    const resumeAt = player?.getPosition() ?? 0;
    setRun({ ...IDLE, running: true, stage: 'render' });
    await player?.releaseAudio();
    try {
      const result = await exportAudio({
        ...settings,
        source: source.channels,
        sampleRate: source.sampleRate,
        segments,
        params,
        signal: abort.signal,
        onProgress: (stage, fraction) => setRun((prev) => ({ ...prev, running: true, stage, fraction })),
      });
      const name = exportFileName(fileName, result.extension);
      saveBytes(result.data, name, result.mime);
      setRun({ ...IDLE, stats: result.stats, fileName: name });
    } catch (err) {
      const cancelled = err instanceof DOMException && err.name === 'AbortError';
      setRun({ ...IDLE, error: cancelled ? null : 'FAILED' });
    } finally {
      controller.current = null;
      await player?.replaceAudio(workingRef.current, resumeAt).catch(() => undefined);
    }
  }, [sourceRef, workingRef, playerRef, fileName, segments, params, settings]);

  const cancel = useCallback(() => controller.current?.abort(), []);
  const dismiss = useCallback(() => setRun(IDLE), []);

  useEffect(() => () => controller.current?.abort(), []);

  return { settings, setSettings, run, start, cancel, dismiss };
}
