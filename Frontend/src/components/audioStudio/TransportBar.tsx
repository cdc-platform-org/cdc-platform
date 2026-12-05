/**
 * Transport row under the waveform: play / pause / stop, +-5 s jumps, loop, undo / redo, zoom, the A/B compare switch and
 * the time read-out. Pure presentation: every action comes from hooks/useAudioStudio.ts.
 */
import { ArrowLeftRight, Pause, Play, Redo2, Repeat, SkipBack, SkipForward, Square, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { formatTime } from './engine/units';

interface Props {
  playing: boolean;
  position: number;
  duration: number;
  loop: boolean;
  compare: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  disabled?: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onNudge: (delta: number) => void;
  onLoop: (on: boolean) => void;
  onCompare: (on: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoom: (direction: 1 | -1) => void;
}

const icon = 'w-5 h-5';
const button = 'inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-cdc-border bg-cdc-surface text-cdc-ink hover:border-cdc-primary/40 hover:bg-cdc-primary-soft disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors';
// `!` so the active colours beat the default surface colours of `button` whatever the CSS order.
const active = '!bg-cdc-primary !text-white !border-cdc-primary hover:!bg-cdc-primary-hover';

export default function TransportBar(p: Props) {
  const { t } = useTranslation('audioStudio');
  const off = !!p.disabled;
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('transport.label')}>
      <button type="button" className={`${button} ${active} px-4 gap-2 font-bold`} onClick={p.onTogglePlay} disabled={off} data-testid="play" aria-label={p.playing ? t('transport.pause') : t('transport.play')} aria-keyshortcuts="Space">
        {p.playing ? <Pause className={icon} aria-hidden /> : <Play className={icon} aria-hidden />}
        <span className="hidden sm:inline">{p.playing ? t('transport.pause') : t('transport.play')}</span>
      </button>
      <button type="button" className={button} onClick={p.onStop} disabled={off} aria-label={t('transport.stop')} title={t('transport.stop')}><Square className={icon} aria-hidden /></button>
      <button type="button" className={button} onClick={() => p.onNudge(-5)} disabled={off} aria-label={t('transport.back')} title={t('transport.back')}><SkipBack className={icon} aria-hidden /></button>
      <button type="button" className={button} onClick={() => p.onNudge(5)} disabled={off} aria-label={t('transport.forward')} title={t('transport.forward')}><SkipForward className={icon} aria-hidden /></button>
      <button type="button" className={`${button} ${p.loop ? active : ''}`} onClick={() => p.onLoop(!p.loop)} disabled={off} aria-pressed={p.loop} aria-label={t('transport.loop')} title={t('transport.loop')} data-testid="loop"><Repeat className={icon} aria-hidden /></button>

      <span className="tabular-nums font-extrabold text-cdc-ink text-sm px-2" data-testid="time" aria-live="off">
        {formatTime(p.position)} <span className="text-cdc-muted font-bold">/ {formatTime(p.duration)}</span>
      </span>

      <span className="flex-1" />

      <button type="button" className={`${button} gap-2 px-3 text-sm font-bold ${p.compare ? active : ''}`} onClick={() => p.onCompare(!p.compare)} disabled={off} aria-pressed={p.compare} data-testid="compare" title={t('transport.compareHint')}>
        <ArrowLeftRight className={icon} aria-hidden />
        <span>{p.compare ? t('transport.backToProcessed') : t('transport.hearOriginal')}</span>
      </button>
      <button type="button" className={button} onClick={p.onUndo} disabled={off || !p.canUndo} data-testid="undo" aria-label={t('transport.undo')} title={`${t('transport.undo')} (Ctrl+Z)`}><Undo2 className={icon} aria-hidden /></button>
      <button type="button" className={button} onClick={p.onRedo} disabled={off || !p.canRedo} data-testid="redo" aria-label={t('transport.redo')} title={`${t('transport.redo')} (Ctrl+Shift+Z)`}><Redo2 className={icon} aria-hidden /></button>
      <button type="button" className={button} onClick={() => p.onZoom(-1)} disabled={off || !p.canZoomOut} data-testid="zoom-out" aria-label={t('transport.zoomOut')} title={t('transport.zoomOut')}><ZoomOut className={icon} aria-hidden /></button>
      <button type="button" className={button} onClick={() => p.onZoom(1)} disabled={off || !p.canZoomIn} data-testid="zoom-in" aria-label={t('transport.zoomIn')} title={t('transport.zoomIn')}><ZoomIn className={icon} aria-hidden /></button>
    </div>
  );
}
