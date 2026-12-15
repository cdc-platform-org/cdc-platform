/**
 * "Edit" tab: the selection read-out, mark start / end at the playhead (the touch-friendly way to select), Trim and Cut,
 * and the fade-in / fade-out sliders. Not here: the history and the audio swap behind Trim / Cut (hooks/useAudioStudio.ts).
 */
import { Scissors, Crop, SquareDashed, X } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolSecondaryButton } from '../../tools/ToolShell';
import { FADE_MAX_SEC, MIN_SELECTION_SEC } from '../engine/types';
import { formatTime } from '../engine/units';
import type { AudioStudio } from '../hooks/useAudioStudio';
import { Panel, SliderRow } from '../ui';


export default function EditPanel({ studio }: { studio: AudioStudio }) {
  const { t } = useTranslation('audioStudio');
  const { selection, duration, project } = studio;
  const markStart = () => {
    const at = studio.getPosition();
    const end = selection && selection.end > at + MIN_SELECTION_SEC ? selection.end : duration;
    if (end - at >= MIN_SELECTION_SEC) studio.setSelection({ start: at, end });
  };
  const markEnd = () => {
    const at = studio.getPosition();
    const start = selection && selection.start < at - MIN_SELECTION_SEC ? selection.start : 0;
    if (at - start >= MIN_SELECTION_SEC) studio.setSelection({ start, end: at });
  };
  const fadeMax = Math.max(0, Math.min(FADE_MAX_SEC, duration));
  const button = `${toolSecondaryButton} !px-3 !py-2 min-h-[44px] disabled:opacity-40 disabled:cursor-not-allowed`;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Panel title={t('edit.selection')} hint={t('edit.hint')}>
        <dl className="grid grid-cols-3 gap-2 mb-3 text-center" data-testid="selection-readout">
          {([['start', selection?.start], ['end', selection?.end], ['length', selection ? selection.end - selection.start : undefined]] as const).map(([key, value]) => (
            <div key={key} className="rounded-xl bg-cdc-bg border border-cdc-border py-2">
              <dt className="text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t(`edit.${key}`)}</dt>
              <dd className="text-sm font-extrabold tabular-nums text-cdc-ink">{value === undefined ? '—' : formatTime(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2 mb-3">
          <button type="button" className={button} onClick={markStart} data-testid="mark-start">{t('edit.markStart')}</button>
          <button type="button" className={button} onClick={markEnd} data-testid="mark-end">{t('edit.markEnd')}</button>
          <button type="button" className={button} onClick={() => studio.setSelection({ start: 0, end: duration })} data-testid="select-all"><SquareDashed className="w-4 h-4" aria-hidden />{t('edit.selectAll')}</button>
          <button type="button" className={button} onClick={() => studio.setSelection(null)} disabled={!selection} data-testid="clear-selection"><X className="w-4 h-4" aria-hidden />{t('edit.clear')}</button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={studio.trim} disabled={!selection} data-testid="trim" title={t('edit.trimHint')}><Crop className="w-4 h-4" aria-hidden />{t('edit.trim')}</button>
          <button type="button" className={button} onClick={studio.cut} disabled={!selection} data-testid="cut" title={t('edit.cutHint')}><Scissors className="w-4 h-4" aria-hidden />{t('edit.cut')}</button>
        </div>
      </Panel>
      <Panel title={t('edit.fades')} hint={t('edit.fadesHint')}>
        <SliderRow testId="fade-in" label={t('edit.fadeIn')} valueText={t('edit.seconds', { value: project.params.fadeInSec.toFixed(1) })} value={project.params.fadeInSec} min={0} max={fadeMax} step={0.1} onChange={(value) => studio.setFade('fadeInSec', value)} />
        <SliderRow testId="fade-out" label={t('edit.fadeOut')} valueText={t('edit.seconds', { value: project.params.fadeOutSec.toFixed(1) })} value={project.params.fadeOutSec} min={0} max={fadeMax} step={0.1} onChange={(value) => studio.setFade('fadeOutSec', value)} />
      </Panel>
    </div>
  );
}
