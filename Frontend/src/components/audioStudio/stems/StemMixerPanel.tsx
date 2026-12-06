/**
 * The Pro Stem mixer screen: quick-mix presets, one row per stem (Solo / Mute / volume / pan / waveform on a shared
 * time axis with one playhead), stem-aware key + speed, transport and the mix export.
 * The audio work is in hooks/useStemStudio.ts and stems/; this file is layout and wiring only.
 */
import { useEffect, useRef } from 'react';
import { Loader2, Pause, Play, Square, Trash2 } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolSecondaryButton } from '../../tools/ToolShell';
import { stretchKnownBroken } from '../engine/stretchNode';
import { formatSemitones, formatSpeed, formatTime } from '../engine/units';
import { PITCH_MAX, PITCH_MIN, PITCH_STEP, SPEED_MAX, SPEED_MIN, SPEED_STEP } from '../engine/types';
import { useMixExport } from '../hooks/useMixExport';
import type { StemStudio } from '../hooks/useStemStudio';
import MixExportPanel from '../panels/MixExportPanel';
import { Panel, SliderRow } from '../ui';
import { PRESET_IDS, detectPreset, presetIsEmpty } from './presets';
import ChordStrip from './ChordStrip';
import StemWaveRow from './StemWaveRow';
import { TRACK_KEYS, isAudible } from './types';

const iconButton = 'inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-cdc-border bg-cdc-surface text-cdc-ink hover:border-cdc-primary/40 hover:bg-cdc-primary-soft disabled:opacity-40 cursor-pointer transition-colors';

export default function StemMixerPanel({ stems, baseName }: { stems: StemStudio; baseName: string }) {
  const { t } = useTranslation('audioStudioPro');
  const rows = useRef<HTMLDivElement>(null);
  const exporter = useMixExport(stems.exportMix, baseName, 'mix');
  const busy = stems.status === 'rendering' || stems.status === 'loading';
  const active = detectPreset(stems.mix, stems.available);

  // One animation frame loop moves every row's playhead: no React render per frame.
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const duration = stems.duration;
      if (rows.current && duration > 0) {
        const pct = Math.min(100, Math.max(0, (stems.getPosition() / duration) * 100));
        rows.current.querySelectorAll<HTMLElement>('[data-playhead]').forEach((el) => { el.style.left = `${pct}%`; });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stems]);

  // Known from this mixer's own failed render, or from the editor having found the engine dead earlier in this page.
  const noStretch = stems.stretchUnavailable || stretchKnownBroken();
  const requestedKey = stems.requested.semitones;
  const pending = requestedKey !== stems.applied.semitones || stems.requested.speed !== stems.applied.speed;

  return (
    <div data-testid="stem-mixer">
      <Panel title={t('stems.presetsTitle')} hint={t('stems.presetsHint')}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('stems.presetsTitle')}>
          {PRESET_IDS.map((id) => (
            <button
              key={id}
              type="button"
              disabled={busy || presetIsEmpty(id, stems.available)}
              aria-pressed={active === id}
              data-testid={`preset-${id}`}
              onClick={() => stems.preset(id)}
              className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-sm font-bold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${active === id ? 'bg-cdc-primary text-white border-cdc-primary shadow-sm' : 'bg-cdc-surface text-cdc-ink border-cdc-border hover:border-cdc-primary/40 hover:bg-cdc-primary-soft'}`}
            >
              {t(`stems.presets.${id}`)}
            </button>
          ))}
        </div>
      </Panel>

      <div className="rounded-card border border-cdc-border bg-cdc-surface shadow-card p-3 md:p-4 my-4">
        <fieldset disabled={busy} className="min-w-0">
          <div ref={rows}>
            <ChordStrip analysis={stems.chords} analyzing={stems.chordsAnalyzing} semitones={stems.applied.semitones} speed={stems.applied.speed} duration={stems.duration} position={stems.position} />
            {TRACK_KEYS.filter((key) => stems.available.includes(key)).map((key) => (
              <StemWaveRow
                key={key}
                trackKey={key}
                mix={stems.mix[key]}
                audible={isAudible(stems.mix, key, stems.available)}
                peaks={stems.peaks[key]}
                duration={stems.duration}
                onChange={(patch) => stems.patchTrack(key, patch)}
                onSeek={stems.seek}
              />
            ))}
          </div>
        </fieldset>
        {TRACK_KEYS.some((key) => !stems.available.includes(key) && key !== 'other') && (
          <p className="text-xs text-cdc-muted mt-3" data-testid="missing-stems">
            {t('stems.missing', { names: TRACK_KEYS.filter((key) => !stems.available.includes(key) && key !== 'other').map((key) => t(`stems.names.${key}`)).join(', ') })}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 mt-3" role="toolbar" aria-label={t('stems.transport')}>
          <button type="button" className={`${iconButton} !bg-cdc-primary !text-white !border-cdc-primary px-4 gap-2 font-bold`} disabled={busy} onClick={stems.togglePlay} data-testid="stem-play" aria-label={stems.playing ? t('stems.pause') : t('stems.play')}>
            {stems.playing ? <Pause className="w-5 h-5" aria-hidden /> : <Play className="w-5 h-5" aria-hidden />}
            <span className="hidden sm:inline">{stems.playing ? t('stems.pause') : t('stems.play')}</span>
          </button>
          <button type="button" className={iconButton} disabled={busy} onClick={stems.stop} aria-label={t('stems.stop')} title={t('stems.stop')}><Square className="w-5 h-5" aria-hidden /></button>
          <span className="tabular-nums font-extrabold text-cdc-ink text-sm px-2" data-testid="stem-time">
            {formatTime(stems.position)} <span className="text-cdc-muted font-bold">/ {formatTime(stems.duration)}</span>
          </span>
          <span className="flex-1" />
          <button type="button" className={`${iconButton} gap-2 px-3 text-sm font-bold`} onClick={stems.clear} data-testid="stem-clear"><Trash2 className="w-4 h-4" aria-hidden />{t('stems.newSong')}</button>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Panel title={t('stems.pitchTitle')} hint={t('stems.pitchHint')}>
          {noStretch && <p role="alert" data-testid="stems-stretch-unavailable" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-400/40 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">{t('stems.stretchUnavailable')}</p>}
          <fieldset disabled={stems.status === 'loading' || noStretch} className="min-w-0 disabled:opacity-50">
            <SliderRow
              label={t('stems.key')}
              valueText={formatSemitones(requestedKey)}
              ariaValueText={t('stems.keyAria', { value: formatSemitones(requestedKey) })}
              value={requestedKey}
              min={PITCH_MIN} max={PITCH_MAX} step={PITCH_STEP}
              onChange={(semitones) => stems.setRequested({ semitones })}
              testId="stem-key"
            />
            <SliderRow
              label={t('stems.speed')}
              valueText={formatSpeed(stems.requested.speed)}
              value={stems.requested.speed}
              min={SPEED_MIN} max={SPEED_MAX} step={SPEED_STEP}
              onChange={(speed) => stems.setRequested({ speed })}
              testId="stem-speed"
            />
            <button type="button" className={toolSecondaryButton} onClick={() => stems.setRequested({ semitones: 0, speed: 1 })} disabled={requestedKey === 0 && stems.requested.speed === 1} data-testid="stem-reset">{t('stems.resetPitch')}</button>
          </fieldset>
          <p className="text-xs text-cdc-muted mt-3 leading-relaxed" data-testid="pitch-status" role="status">
            {stems.status === 'rendering' && stems.progress
              ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('stems.rendering', { done: stems.progress.done + 1, total: stems.progress.total })}</span>
              : pending ? t('stems.pending') : t('stems.drumsNote')}
          </p>
          {stems.errorCode === 'RENDER' && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-300">{t('stems.errors.RENDER')}</p>}
        </Panel>

        <MixExportPanel exporter={exporter} disabled={busy} testPrefix="mix" />
      </div>
    </div>
  );
}
