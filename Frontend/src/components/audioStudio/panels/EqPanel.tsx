/**
 * "Equalizer" tab: three smart presets (light bass, deep bass, clean vocal), an 80 Hz low-cut switch and five band
 * sliders. Moving a band by hand switches the preset to "custom". Not here: the filters (engine/graph.ts) and the preset
 * numbers (engine/presets.ts).
 */
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolSecondaryButton } from '../../tools/ToolShell';
import { EQ_PRESET_ORDER, applyPreset } from '../engine/presets';
import { EQ_BAND_FREQS, EQ_GAIN_LIMIT_DB, type EqBands, type EqPresetId } from '../engine/types';
import type { AudioStudio } from '../hooks/useAudioStudio';
import { Choice, Panel, SliderRow, Toggle } from '../ui';

const freqLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);
const dbLabel = (db: number) => `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;

export default function EqPanel({ studio }: { studio: AudioStudio }) {
  const { t } = useTranslation('audioStudio');
  const eq = studio.project.params.eq;
  const setBand = (index: number, gain: number) => {
    const bands = [...eq.bands] as EqBands;
    bands[index] = gain;
    studio.updateParams({ eq: { ...eq, bands, preset: 'custom' } }, 'eq');
  };
  const options = EQ_PRESET_ORDER.map((key) => ({ key, label: t(`eq.preset.${key}`) }));

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title={t('eq.presets')} hint={eq.preset === 'custom' ? t('eq.custom') : undefined}>
        <Choice<EqPresetId | 'custom'> ariaLabel={t('eq.presets')} testId="eq-preset" options={options} value={eq.preset} onChange={(id) => { if (id !== 'custom') studio.updateParams({ eq: applyPreset(id) }); }} />
        <div className="mt-3">
          <Toggle testId="low-cut" checked={eq.lowCut} label={t('eq.lowCut')} hint={t('eq.lowCutHint')} onChange={(on) => studio.updateParams({ eq: { ...eq, lowCut: on, preset: 'custom' } })} />
        </div>
        <button type="button" className={`${toolSecondaryButton} !px-3 !py-2 min-h-[44px] mt-2`} disabled={eq.preset === 'flat'} onClick={() => studio.updateParams({ eq: applyPreset('flat') })} data-testid="eq-reset">
          <RotateCcw className="w-4 h-4" aria-hidden />{t('eq.reset')}
        </button>
      </Panel>
      <Panel title={t('eq.bands')}>
        {EQ_BAND_FREQS.map((hz, i) => (
          <SliderRow key={hz} testId={`eq-band-${i}`} label={freqLabel(hz)} valueText={dbLabel(eq.bands[i])} value={eq.bands[i]} min={-EQ_GAIN_LIMIT_DB} max={EQ_GAIN_LIMIT_DB} step={0.5} onChange={(value) => setBand(i, value)} />
        ))}
      </Panel>
    </div>
  );
}
