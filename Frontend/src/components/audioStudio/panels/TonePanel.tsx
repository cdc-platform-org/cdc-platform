/**
 * "Pitch & speed" tab: key change in half steps and tempo change that do not affect each other, plus the detected key
 * and BPM of the track (a guess, shown with its limits). Not here: the DSP (engine/graph.ts, Signalsmith) and detection
 * (engine/analysis.ts).
 */
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolSecondaryButton } from '../../tools/ToolShell';
import { PITCH_MAX, PITCH_MIN, PITCH_STEP, SPEED_MAX, SPEED_MIN, SPEED_STEP } from '../engine/types';
import { formatSemitones, formatSpeed, keyName, snap, transposeKey } from '../engine/units';
import type { AudioStudio } from '../hooks/useAudioStudio';
import { Panel, SliderRow } from '../ui';

export default function TonePanel({ studio }: { studio: AudioStudio }) {
  const { t } = useTranslation('audioStudio');
  const { semitones, speed } = studio.project.params;
  const analysis = studio.analysis;
  const found = analysis && analysis !== 'pending' ? analysis : null;
  const [bpmScale, setBpmScale] = useState<0.5 | 1 | 2>(1);
  const baseBpm = found?.bpm ? found.bpm * bpmScale : null;
  const reset = `${toolSecondaryButton} !px-3 !py-2 min-h-[44px]`;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title={t('tone.title')} hint={t('tone.hint')}>
        {studio.stretchUnavailable && <p role="alert" data-testid="stretch-unavailable" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-400/40 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">{t('engine.stretchUnavailable')}</p>}
        <fieldset disabled={studio.stretchUnavailable} className="min-w-0 disabled:opacity-50">
          <SliderRow
            testId="pitch" label={t('tone.pitch')} valueText={formatSemitones(semitones)}
            ariaValueText={t('tone.pitchAria', { value: formatSemitones(semitones) })}
            value={semitones} min={PITCH_MIN} max={PITCH_MAX} step={PITCH_STEP}
            onChange={(value) => studio.updateParams({ semitones: snap(value, PITCH_STEP) }, 'pitch')}
          />
          <SliderRow
            testId="speed" label={t('tone.speed')} valueText={formatSpeed(speed)}
            value={speed} min={SPEED_MIN} max={SPEED_MAX} step={SPEED_STEP}
            onChange={(value) => studio.updateParams({ speed: snap(value, SPEED_STEP) }, 'speed')}
          />
          <button type="button" className={reset} disabled={(semitones === 0 && speed === 1)} data-testid="tone-reset" onClick={() => studio.updateParams({ semitones: 0, speed: 1 })}>
            <RotateCcw className="w-4 h-4" aria-hidden />{t('tone.reset')}
          </button>
        </fieldset>
      </Panel>
      <Panel title={t('tone.analysisTitle')} hint={t('tone.analysisHint')}>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="rounded-xl bg-cdc-bg border border-cdc-border p-3" data-testid="key-card">
            <div className="text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t('tone.key')}</div>
            {analysis === 'pending' && <div className="text-sm text-cdc-muted mt-1">{t('tone.analyzing')}</div>}
            {analysis !== 'pending' && !found?.key && <div className="text-sm text-cdc-muted mt-1">{t('tone.unknown')}</div>}
            {found?.key && (
              <>
                <div className="text-xl font-extrabold text-cdc-ink" data-testid="key-value">{keyName(found.key.key)}</div>
                {semitones !== 0 && <div className="text-xs text-cdc-muted" data-testid="key-now">{t('tone.keyNow', { key: keyName(transposeKey(found.key.key, semitones)) })}</div>}
                {found.key.confidence < 0.35 && <div className="text-xs text-amber-600 dark:text-amber-300 mt-1">{t('tone.lowConfidence')}</div>}
              </>
            )}
          </div>
          <div className="rounded-xl bg-cdc-bg border border-cdc-border p-3" data-testid="bpm-card">
            <div className="text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t('tone.bpm')}</div>
            {analysis === 'pending' && <div className="text-sm text-cdc-muted mt-1">{t('tone.analyzing')}</div>}
            {analysis !== 'pending' && !baseBpm && <div className="text-sm text-cdc-muted mt-1">{t('tone.unknown')}</div>}
            {baseBpm && (
              <>
                <div className="text-xl font-extrabold text-cdc-ink" data-testid="bpm-value">{Math.round(baseBpm)}</div>
                {speed !== 1 && <div className="text-xs text-cdc-muted">{t('tone.bpmNow', { bpm: Math.round(baseBpm * speed) })}</div>}
                <div className="flex gap-1.5 mt-2">
                  <button type="button" className="text-xs font-bold rounded-lg border border-cdc-border px-2 py-1 min-h-[32px] cursor-pointer hover:bg-cdc-primary-soft" onClick={() => setBpmScale((s) => (s === 0.5 ? 1 : 0.5))} aria-pressed={bpmScale === 0.5}>{t('tone.half')}</button>
                  <button type="button" className="text-xs font-bold rounded-lg border border-cdc-border px-2 py-1 min-h-[32px] cursor-pointer hover:bg-cdc-primary-soft" onClick={() => setBpmScale((s) => (s === 2 ? 1 : 2))} aria-pressed={bpmScale === 2}>{t('tone.double')}</button>
                </div>
              </>
            )}
          </div>
        </div>
        <p className="text-xs text-cdc-muted leading-relaxed">{t('tone.guessNote')}</p>
      </Panel>
    </div>
  );
}
