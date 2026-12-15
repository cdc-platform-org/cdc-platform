/**
 * Audio Studio editor mode (free, in the browser): composes the dropzone, the waveform, the transport bar and the five tool tabs.
 * The audio never leaves this tab. State lives in hooks/useAudioStudio.ts (editing), hooks/useStudioExport.ts (export)
 * and hooks/useStudioShortcuts.ts (keys); sound processing in engine/. This file is only layout + wiring.
 */
import { useState } from 'react';
import { AudioLines, FileAudio, Mic2, Scissors, SlidersHorizontal, Waves } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { ToolChip, ToolTabs, type ToolTab } from '../tools/ToolShell';
import FileDropzone from './FileDropzone';
import TransportBar from './TransportBar';
import WaveformView from './WaveformView';
import type { AudioStudio as StudioState } from './hooks/useAudioStudio';
import { useStudioExport } from './hooks/useStudioExport';
import { useStudioShortcuts } from './hooks/useStudioShortcuts';
import EditPanel from './panels/EditPanel';
import EqPanel from './panels/EqPanel';
import ExportPanel from './panels/ExportPanel';
import TonePanel from './panels/TonePanel';
import VocalPanel from './panels/VocalPanel';

type TabKey = 'edit' | 'tone' | 'eq' | 'vocals' | 'export';
/** Waveform zoom in pixels per second; 0 fits the whole track into the width. */
const ZOOM_STEPS = [0, 20, 50, 100, 200, 400];

/** The single-file editor. Its state (`studio`) lives in StudioWorkspace so it survives a switch to another mode. */
export default function AudioStudio({ studio }: { studio: StudioState }) {
  const { t } = useTranslation('audioStudio');
  const exporter = useStudioExport({
    sourceRef: studio.refs.sourceRef, workingRef: studio.refs.workingRef, playerRef: studio.refs.playerRef,
    fileName: studio.fileName, segments: studio.project.segments, params: studio.project.params,
  });
  const [tab, setTab] = useState<TabKey>('edit');
  const [zoomIndex, setZoomIndex] = useState(0);
  const locked = exporter.run.running;
  const zoom = (direction: 1 | -1) => setZoomIndex((index) => Math.min(ZOOM_STEPS.length - 1, Math.max(0, index + direction)));

  useStudioShortcuts({
    enabled: studio.ready && !locked, loop: studio.loop, togglePlay: studio.togglePlay, nudge: studio.nudge, seek: studio.seek,
    setLoop: studio.setLoop, cut: studio.cut, trim: studio.trim, undo: studio.undo, redo: studio.redo, zoom,
  });

  if (!studio.ready) {
    return <FileDropzone onFile={studio.loadFile} busy={studio.busy} errorCode={studio.errorCode} />;
  }

  const tabs: ToolTab<TabKey>[] = [
    { key: 'edit', label: t('tabs.edit'), icon: Scissors },
    { key: 'tone', label: t('tabs.tone'), icon: AudioLines },
    { key: 'eq', label: t('tabs.eq'), icon: SlidersHorizontal },
    { key: 'vocals', label: t('tabs.vocals'), icon: Mic2 },
    { key: 'export', label: t('tabs.export'), icon: Waves },
  ];

  return (
    <div data-testid="studio">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <ToolChip tone="brand" icon={FileAudio}><span className="max-w-[60vw] md:max-w-md truncate" data-testid="file-name">{studio.fileName}</span></ToolChip>
        <ToolChip tone="success">{t('privacy')}</ToolChip>
        <span className="flex-1" />
        <div className="w-full sm:w-auto"><FileDropzone compact onFile={studio.loadFile} busy={studio.busy || locked} errorCode={studio.errorCode} /></div>
      </div>

      <fieldset disabled={locked} className="min-w-0">
        <div className="rounded-card border border-cdc-border bg-cdc-surface shadow-card p-3 md:p-4 mb-4">
          <WaveformView
            peaks={studio.peaks} duration={studio.duration} zoom={ZOOM_STEPS[zoomIndex]} selection={studio.selection}
            playing={studio.playing} position={studio.position} getPosition={studio.getPosition}
            onSeek={studio.seek} onSelect={studio.setSelection} ariaLabel={t('waveform')}
          />
          <div className="mt-3">
            <TransportBar
              playing={studio.playing} position={studio.position} duration={studio.duration} loop={studio.loop} compare={studio.compare}
              canUndo={studio.canUndo} canRedo={studio.canRedo} canZoomIn={zoomIndex < ZOOM_STEPS.length - 1} canZoomOut={zoomIndex > 0}
              onTogglePlay={() => void studio.togglePlay()} onStop={studio.stop} onNudge={studio.nudge} onLoop={studio.setLoop}
              onCompare={studio.setCompare} onUndo={studio.undo} onRedo={studio.redo} onZoom={zoom}
            />
          </div>
          <p className="text-xs text-cdc-muted mt-3 hidden md:block">{t('transport.hotkeys')}</p>
        </div>
      </fieldset>

      <ToolTabs<TabKey> tabs={tabs} active={tab} onChange={setTab} ariaLabel={t('tabs.label')} />
      <div role="tabpanel" data-testid={`panel-${tab}`}>
        {tab === 'export' ? <ExportPanel studio={studio} exporter={exporter} /> : (
          // Editing is locked while an export renders; the export tab handles its own lock so Cancel keeps working.
          <fieldset disabled={locked} className="min-w-0">
            {tab === 'edit' && <EditPanel studio={studio} />}
            {tab === 'tone' && <TonePanel studio={studio} />}
            {tab === 'eq' && <EqPanel studio={studio} />}
            {tab === 'vocals' && <VocalPanel studio={studio} />}
          </fieldset>
        )}
      </div>
    </div>
  );
}
