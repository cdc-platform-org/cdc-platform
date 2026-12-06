/**
 * Export controls for a mix made in the stem mixer or the Vocal Booth: WAV 16/24 or MP3, optional loudness normalising,
 * progress with Cancel and the loudness / peak of the finished file. Same look and texts as the editor's Export tab
 * (the `audioStudio` namespace's `export.*` keys); the file is made in this tab and never uploaded.
 * Not here: the render (engine/exporter.ts `finishExport`) and the state (hooks/useMixExport.ts).
 */
import { Download, Loader2, X } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton, toolSecondaryButton } from '../../tools/ToolShell';
import { LOUDNESS_TARGETS, MP3_BITRATES, type ExportFormat, type LoudnessTarget, type Mp3Bitrate, type WavBits } from '../engine/types';
import type { MixExporter } from '../hooks/useMixExport';
import { Choice, Panel, Toggle } from '../ui';

const lufsText = (value: number | null) => (value === null ? '—' : `${value.toFixed(1)} LUFS`);

export default function MixExportPanel({ exporter, disabled, testPrefix = 'mix' }: { exporter: MixExporter; disabled?: boolean; testPrefix?: string }) {
  const { t } = useTranslation('audioStudio');
  const { settings, setSettings, run } = exporter;
  const normalize = settings.normalizeLufs !== null;
  const patch = (change: Partial<typeof settings>) => setSettings({ ...settings, ...change });
  const id = (name: string) => `${testPrefix}-${name}`;

  return (
    <Panel title={t('export.format')}>
      <fieldset disabled={run.running || disabled} className="min-w-0">
        <Choice<ExportFormat> ariaLabel={t('export.format')} testId={id('format')} value={settings.format} onChange={(format) => patch({ format })} options={[{ key: 'wav', label: t('export.wav') }, { key: 'mp3', label: t('export.mp3') }]} />
        <div className="mt-3">
          {settings.format === 'wav' ? (
            <Choice<`${WavBits}`> ariaLabel={t('export.bits')} testId={id('bits')} value={`${settings.wavBits}`} onChange={(bits) => patch({ wavBits: Number(bits) as WavBits })} options={[{ key: '16', label: t('export.bits16') }, { key: '24', label: t('export.bits24') }]} />
          ) : (
            <Choice<`${Mp3Bitrate}`> ariaLabel={t('export.bitrate')} testId={id('bitrate')} value={`${settings.mp3Kbps}`} onChange={(kbps) => patch({ mp3Kbps: Number(kbps) as Mp3Bitrate })} options={MP3_BITRATES.map((kbps) => ({ key: `${kbps}` as `${Mp3Bitrate}`, label: `${kbps} kbps` }))} />
          )}
        </div>
        <Toggle testId={id('normalize')} checked={normalize} label={t('export.normalize')} hint={t('export.normalizeHint')} onChange={(on) => patch({ normalizeLufs: on ? LOUDNESS_TARGETS[0] : null })} />
        {normalize && (
          <Choice<`${LoudnessTarget}`> ariaLabel={t('export.target')} testId={id('target')} value={`${settings.normalizeLufs}` as `${LoudnessTarget}`} onChange={(value) => patch({ normalizeLufs: Number(value) })} options={LOUDNESS_TARGETS.map((target) => ({ key: `${target}` as `${typeof target}`, label: `${target} LUFS` }))} />
        )}
      </fieldset>

      <div className="mt-4">
        {run.running ? (
          <div role="status" aria-live="polite" data-testid={id('progress')}>
            <div className="flex items-center gap-2 text-sm font-bold text-cdc-ink"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(`export.stage.${run.stage ?? 'render'}`)}</div>
            <div className="h-2 rounded-full bg-cdc-bg border border-cdc-border mt-3 overflow-hidden">
              <div className={`h-full bg-cdc-primary ${run.fraction === null ? 'w-1/3 animate-pulse' : ''}`} style={run.fraction === null ? undefined : { width: `${Math.round(run.fraction * 100)}%` }} />
            </div>
            <button type="button" className={`${toolSecondaryButton} mt-3 !py-2`} onClick={exporter.cancel} data-testid={id('cancel')}><X className="w-4 h-4" aria-hidden />{t('export.cancel')}</button>
          </div>
        ) : (
          <button type="button" className={toolPrimaryButton} disabled={disabled} onClick={() => void exporter.start()} data-testid={id('start')}><Download className="w-4 h-4" aria-hidden />{t('export.start', { format: settings.format.toUpperCase() })}</button>
        )}
        {run.error && <p role="alert" className="text-sm text-red-600 dark:text-red-300 mt-3" data-testid={id('error')}>{t('export.failed')}</p>}
        {run.stats && (
          <dl className="mt-4 grid grid-cols-3 gap-2 text-center" data-testid={id('result')}>
            {([
              ['resultLoudness', lufsText(run.stats.lufsAfter)],
              ['resultPeak', run.stats.peakDb === null ? '—' : `${run.stats.peakDb.toFixed(1)} dBFS`],
              ['resultGain', `${run.stats.gainDb > 0 ? '+' : ''}${run.stats.gainDb.toFixed(1)} dB`],
            ] as const).map(([key, value]) => (
              <div key={key} className="rounded-xl bg-cdc-bg border border-cdc-border py-2 px-2 min-w-0">
                <dt className="text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t(`export.${key}`)}</dt>
                <dd className="text-sm font-extrabold tabular-nums text-cdc-ink truncate" data-testid={id(key)}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <p className="text-xs text-cdc-muted mt-3">{t('export.privacy')}</p>
    </Panel>
  );
}
