/**
 * Export state shared by the stem mixer and the Vocal Booth: format choices, the running render (stage, progress, Cancel)
 * and the result numbers. The caller supplies the render (`render`), this hook handles settings, abort and the download.
 * The audio editor has its own, older twin (hooks/useStudioExport.ts), which also hands its preview player's memory back.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { exportFileName, saveBytes } from '../engine/download';
import type { ExportResult, ExportStage, ExportStats } from '../engine/exporter';
import type { ExportFormat, Mp3Bitrate, WavBits } from '../engine/types';

export interface MixExportSettings {
  format: ExportFormat;
  wavBits: WavBits;
  mp3Kbps: Mp3Bitrate;
  /** Target loudness in LUFS, or `null` for "keep the level". */
  normalizeLufs: number | null;
}

export interface MixExportRequest extends MixExportSettings {
  onProgress: (stage: ExportStage, fraction: number | null) => void;
  signal: AbortSignal;
}

export interface MixExportRun {
  running: boolean;
  stage: ExportStage | null;
  fraction: number | null;
  error: boolean;
  stats: ExportStats | null;
  fileName: string | null;
}

const IDLE: MixExportRun = { running: false, stage: null, fraction: null, error: false, stats: null, fileName: null };
const DEFAULT_SETTINGS: MixExportSettings = { format: 'wav', wavBits: 16, mp3Kbps: 192, normalizeLufs: null };

export type MixExporter = ReturnType<typeof useMixExport>;

export function useMixExport(render: (request: MixExportRequest) => Promise<ExportResult>, baseName: string, suffix: string) {
  const [settings, setSettings] = useState<MixExportSettings>(DEFAULT_SETTINGS);
  const [run, setRun] = useState<MixExportRun>(IDLE);
  const controller = useRef<AbortController | null>(null);

  const start = useCallback(async () => {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setRun({ ...IDLE, running: true, stage: 'render' });
    try {
      const result = await render({ ...settings, signal: abort.signal, onProgress: (stage, fraction) => setRun((prev) => ({ ...prev, running: true, stage, fraction })) });
      const name = exportFileName(baseName, result.extension, suffix);
      saveBytes(result.data, name, result.mime);
      setRun({ ...IDLE, stats: result.stats, fileName: name });
    } catch (err) {
      setRun({ ...IDLE, error: !(err instanceof DOMException && err.name === 'AbortError') });
    } finally {
      controller.current = null;
    }
  }, [render, settings, baseName, suffix]);

  const cancel = useCallback(() => controller.current?.abort(), []);
  useEffect(() => () => controller.current?.abort(), []);

  return { settings, setSettings, run, start, cancel };
}
