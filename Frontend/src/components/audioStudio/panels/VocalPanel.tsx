/**
 * "Vocals" tab: the free vocal remover (Mid/Side filter, runs in real time in the browser). It is a plain signal filter,
 * not AI: the result depends on how the song was mixed, so the panel says so. Not here: the filter (public/audio-worklets/
 * vocal-remover.worklet.js) and the preset wiring (engine/graph.ts).
 */
import { useTranslation } from 'next-i18next';
import type { VocalRemoverMode } from '../engine/types';
import type { AudioStudio } from '../hooks/useAudioStudio';
import { Choice, Panel } from '../ui';

const MODES: VocalRemoverMode[] = ['off', 'classic', 'keepBass', 'vocalBand'];

export default function VocalPanel({ studio }: { studio: AudioStudio }) {
  const { t } = useTranslation('audioStudio');
  const mode = studio.project.params.vocalRemover;
  const mono = studio.refs.sourceRef.current?.channels.length === 1;
  return (
    <Panel title={t('vocals.title')} hint={t('vocals.hint')}>
      <Choice<VocalRemoverMode>
        ariaLabel={t('vocals.title')} testId="vocal-mode" value={mode}
        options={MODES.map((key) => ({ key, label: t(`vocals.mode.${key}`) }))}
        onChange={(value) => studio.updateParams({ vocalRemover: value })}
      />
      <p className="text-sm text-cdc-ink mt-3" data-testid="vocal-desc">{t(`vocals.desc.${mode}`)}</p>
      {mono && <p className="text-sm text-amber-700 dark:text-amber-300 mt-2" role="note">{t('vocals.mono')}</p>}
      <p className="text-xs text-cdc-muted leading-relaxed mt-3">{t('vocals.limits')}</p>
    </Panel>
  );
}
