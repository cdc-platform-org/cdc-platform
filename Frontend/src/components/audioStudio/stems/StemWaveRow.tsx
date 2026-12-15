/**
 * One row of the stem mixer: name, Solo / Mute buttons, volume and pan, and the stem's own waveform on the shared time
 * axis (every row draws the whole song at the same width, so a vertical line means the same moment in all of them).
 * The waveform is a plain canvas: eight wavesurfer instances would be far heavier for no gain here.
 * Not here: the mix state (hooks/useStemStudio.ts), the playhead position (StemMixerPanel.tsx drives it every frame).
 */
import { memo, useEffect, useRef, type MouseEvent } from 'react';
import { useTranslation } from 'next-i18next';
import { GAIN_MAX, type TrackKey, type TrackMix } from './types';

export const TRACK_COLORS: Record<TrackKey, string> = {
  leadVocals: '#7c3aed',
  backingVocals: '#a78bfa',
  drums: '#f59e0b',
  bass: '#0891b2',
  guitar: '#16a34a',
  keys: '#2563eb',
  strings: '#db2777',
  wind: '#ea580c',
  other: '#64748b',
};

interface Props {
  trackKey: TrackKey;
  mix: TrackMix;
  /** False when another stem is soloed and this one is not: it is drawn dimmed. */
  audible: boolean;
  peaks: Float32Array | undefined;
  duration: number;
  onChange: (patch: Partial<TrackMix>) => void;
  onSeek: (seconds: number) => void;
}

function drawPeaks(canvas: HTMLCanvasElement, peaks: Float32Array | undefined, color: string, dim: boolean): void {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, canvas.width, canvas.height);
  if (!peaks || peaks.length === 0) return;
  g.fillStyle = color;
  g.globalAlpha = dim ? 0.25 : 0.9;
  const mid = canvas.height / 2;
  const step = peaks.length / canvas.width;
  for (let x = 0; x < canvas.width; x += 1) {
    const from = Math.floor(x * step);
    const to = Math.max(from + 1, Math.floor((x + 1) * step));
    let peak = 0;
    for (let i = from; i < to && i < peaks.length; i += 1) if (peaks[i] > peak) peak = peaks[i];
    const h = Math.max(1, Math.min(1, peak) * mid);
    g.fillRect(x, mid - h, 1, h * 2);
  }
}

const toggle = 'inline-flex items-center justify-center w-11 h-11 rounded-xl border text-sm font-extrabold cursor-pointer transition-colors';

function StemWaveRow({ trackKey, mix, audible, peaks, duration, onChange, onSeek }: Props) {
  const { t } = useTranslation('audioStudioPro');
  const canvas = useRef<HTMLCanvasElement>(null);
  const label = t(`stems.names.${trackKey}`);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const redraw = () => drawPeaks(el, peaks, TRACK_COLORS[trackKey], !audible);
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [peaks, trackKey, audible]);

  const seekFromClick = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && duration > 0) onSeek(((event.clientX - rect.left) / rect.width) * duration);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[17rem_1fr] gap-2 lg:gap-4 items-center py-3 border-b border-cdc-border last:border-b-0" data-testid={`stem-row-${trackKey}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-2.5 h-9 rounded-full shrink-0" style={{ background: TRACK_COLORS[trackKey] }} aria-hidden />
        <span className="font-extrabold text-sm text-cdc-ink min-w-[6.5rem] flex-1">{label}</span>
        <button
          type="button"
          aria-pressed={mix.solo}
          aria-label={t('stems.solo', { name: label })}
          title={t('stems.solo', { name: label })}
          data-testid={`solo-${trackKey}`}
          onClick={() => onChange({ solo: !mix.solo })}
          className={`${toggle} ${mix.solo ? 'bg-amber-400 border-amber-400 text-white' : 'bg-cdc-surface border-cdc-border text-cdc-ink hover:border-cdc-primary/40'}`}
        >S</button>
        <button
          type="button"
          aria-pressed={mix.mute}
          aria-label={t('stems.mute', { name: label })}
          title={t('stems.mute', { name: label })}
          data-testid={`mute-${trackKey}`}
          onClick={() => onChange({ mute: !mix.mute })}
          className={`${toggle} ${mix.mute ? 'bg-red-500 border-red-500 text-white' : 'bg-cdc-surface border-cdc-border text-cdc-ink hover:border-cdc-primary/40'}`}
        >M</button>
        <label className="flex items-center gap-2 w-full text-xs text-cdc-muted font-bold">
          <span className="w-10 shrink-0">{t('stems.volume')}</span>
          <input
            type="range" min={0} max={GAIN_MAX} step={0.01} value={mix.volume}
            aria-label={t('stems.volumeOf', { name: label })} aria-valuetext={`${Math.round(mix.volume * 100)}%`} data-testid={`volume-${trackKey}`}
            onChange={(event) => onChange({ volume: Number(event.target.value) })}
            className="flex-1 h-8 accent-cdc-primary cursor-pointer"
          />
          <span className="w-10 text-right tabular-nums text-cdc-ink">{Math.round(mix.volume * 100)}%</span>
        </label>
        <label className="flex items-center gap-2 w-full text-xs text-cdc-muted font-bold">
          <span className="w-10 shrink-0">{t('stems.pan')}</span>
          <input
            type="range" min={-1} max={1} step={0.01} value={mix.pan}
            aria-label={t('stems.panOf', { name: label })} aria-valuetext={mix.pan === 0 ? t('stems.center') : `${mix.pan < 0 ? t('stems.left') : t('stems.right')} ${Math.round(Math.abs(mix.pan) * 100)}%`} data-testid={`pan-${trackKey}`}
            onChange={(event) => onChange({ pan: Number(event.target.value) })}
            onDoubleClick={() => onChange({ pan: 0 })}
            className="flex-1 h-8 accent-cdc-primary cursor-pointer"
          />
          <span className="w-10 text-right tabular-nums text-cdc-ink">{mix.pan === 0 ? 'C' : `${mix.pan < 0 ? 'L' : 'R'}${Math.round(Math.abs(mix.pan) * 100)}`}</span>
        </label>
      </div>
      {/* The playhead line sits inside the waveform cell, so it lines up in every row; StemMixerPanel moves every [data-playhead] each frame. */}
      <div className="relative h-16 rounded-lg bg-cdc-bg border border-cdc-border overflow-hidden cursor-pointer" onClick={seekFromClick} data-testid={`wave-${trackKey}`}>
        <canvas ref={canvas} className="absolute inset-0 w-full h-full" aria-hidden />
        <div className="absolute top-0 bottom-0 left-0 w-0.5 bg-cdc-ink pointer-events-none" data-playhead aria-hidden />
      </div>
    </div>
  );
}

export default memo(StemWaveRow);
