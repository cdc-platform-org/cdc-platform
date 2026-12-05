/**
 * Audio Studio (free, in the browser): composes the dropzone, the waveform, the transport bar and the five tool tabs, and
 * owns the keyboard shortcuts. The audio never leaves this tab. State lives in hooks/useAudioStudio.ts (editing) and
 * hooks/useStudioExport.ts (export); sound processing in engine/. This file is only layout + wiring.
 */
import { useEffect, useRef, useState } from 'react';
import { AudioLines, FileAudio, Mic2, Scissors, SlidersHorizontal, Waves } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { ToolChip, ToolTabs, type ToolTab } from '../tools/ToolShell';
import FileDropzone from './FileDropzone';
import TransportBar from './TransportBar';
import WaveformView from './WaveformView';
import { useAudioStudio } from './hooks/useAudioStudio';
import { useStudioExport } from './hooks/useStudioExport';
import EditPanel from './panels/EditPanel';
import EqPanel from './panels/EqPanel';
import ExportPanel from './panels/ExportPanel';
import TonePanel from './panels/TonePanel';
import VocalPanel from './panels/VocalPanel';

type TabKey = 'edit' | 'tone' | 'eq' | 'vocals' | 'export';
/** Waveform zoom in pixels per second; 0 fits the whole track into the width. */
const ZOOM_STEPS = [0, 20, 50, 100, 200, 400];

/**
 * Shortcuts must not steal keys from fields, and must not replace the native Space / Enter of a button the user reached
 * with the KEYBOARD. A button left focused by a mouse click does not count: after clicking a tab, Space should still
 * play (`:focus-visible` cannot tell us: browsers set it on the very keydown we are handling). Sliders keep their
 * arrow keys but Space still plays.
 */
function isTypingTarget(target: EventTarget | null, key: string, focusedByPointer: boolean): boolean {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.isContentEditable || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    if (type === 'range') return key !== ' ';
    if (type === 'checkbox' || type === 'radio') return key === ' ' && !focusedByPointer;
    return true;
  }
  if (key === ' ' && (el.tagName === 'BUTTON' || el.tagName === 'A')) return !focusedByPointer;
  return false;
}

export default function AudioStudio() {
  const { t } = useTranslation('audioStudio');
  const studio = useAudioStudio();
  const exporter = useStudioExport({
    sourceRef: studio.refs.sourceRef, workingRef: studio.refs.workingRef, playerRef: studio.refs.playerRef,
    fileName: studio.fileName, segments: studio.project.segments, params: studio.project.params,
  });
  const [tab, setTab] = useState<TabKey>('edit');
  const [zoomIndex, setZoomIndex] = useState(0);
  const locked = exporter.run.running;
  // True while the focused element got focus from a mouse/touch click rather than from Tab (see isTypingTarget).
  const pointerFocus = useRef(false);

  useEffect(() => {
    const onPointer = () => { pointerFocus.current = true; };
    const onTab = (event: KeyboardEvent) => { if (event.key === 'Tab') pointerFocus.current = false; };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onTab, true);
    return () => { window.removeEventListener('pointerdown', onPointer, true); window.removeEventListener('keydown', onTab, true); };
  }, []);

  const zoom = (direction: 1 | -1) => setZoomIndex((index) => Math.min(ZOOM_STEPS.length - 1, Math.max(0, index + direction)));

  useEffect(() => {
    if (!studio.ready) return;
    const onKey = (event: KeyboardEvent) => {
      if (locked || event.altKey || isTypingTarget(event.target, event.key, pointerFocus.current)) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'z') { event.preventDefault(); if (event.shiftKey) studio.redo(); else studio.undo(); return; }
      if (mod && key === 'y') { event.preventDefault(); studio.redo(); return; }
      if (mod) return;
      if (event.key === ' ') {
        event.preventDefault();
        // Firefox clicks a focused button on the Space KEYUP even after preventDefault; blurring it avoids a second toggle.
        if (event.target instanceof HTMLButtonElement) event.target.blur();
        void studio.togglePlay();
      }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); studio.nudge(event.shiftKey ? -1 : -5); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); studio.nudge(event.shiftKey ? 1 : 5); }
      else if (event.key === 'Home') { event.preventDefault(); studio.seek(0); }
      else if (key === 'l') studio.setLoop(!studio.loop);
      else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); studio.cut(); }
      else if (key === 't') studio.trim();
      else if (event.key === '+' || event.key === '=') zoom(1);
      else if (event.key === '-') zoom(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
