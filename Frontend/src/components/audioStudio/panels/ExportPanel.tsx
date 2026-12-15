/**
 * "Export" tab: WAV 16/24-bit or MP3 128/192/320, optional loudness normalisation (LUFS) and the peak limiter, the
 * progress of a running export with Cancel, and the loudness / peak numbers of the finished file. The file is made in this
 * tab and never uploaded. Not here: rendering and encoding (engine/exporter.ts, hooks/useStudioExport.ts).
 */
import { Download, Loader2, X } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton, toolSecondaryButton } from '../../tools/ToolShell';
import { DEFAULT_SAMPLE_RATE, LOUDNESS_TARGETS, MP3_BITRATES, type ExportFormat, type LoudnessTarget, type Mp3Bitrate, type WavBits } from '../engine/types';
import { formatTime } from '../engine/units';
import type { AudioStudio } from '../hooks/useAudioStudio';
import type { useStudioExport } from '../hooks/useStudioExport';
import { Choice, Panel, Toggle } from '../ui';

type ExportApi = ReturnType<typeof useStudioExport>;

function approximateBytes(seconds: number, format: ExportFormat, bits: WavBits, kbps: Mp3Bitrate, sampleRate: number): number {
  return format === 'wav' ? seconds * sampleRate * 2 * (bits / 8) : (seconds * kbps * 1000) / 8;
}
const megabytes = (bytes: number) => (bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0);
const lufsText = (value: number | null) => (value === null ? '—' : `${value.toFixed(1)} LUFS`);

export default function ExportPanel({ studio, exporter }: { studio: AudioStudio; exporter: ExportApi }) {
  const { t } = useTranslation('audioStudio');
  const { settings, setSettings, run } = exporter;
  const params = studio.project.params;
  const outSeconds = studio.duration / params.speed;
  const normalize = settings.normalizeLufs !== null;
  const patch = (change: Partial<typeof settings>) => setSettings({ ...settings, ...change });
  const size = approximateBytes(outSeconds, settings.format, settings.wavBits, settings.mp3Kbps, studio.refs.sourceRef.current?.sampleRate ?? DEFAULT_SAMPLE_RATE);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <fieldset disabled={run.running} className="min-w-0"><Panel title={t('export.format')}>
        <Choice<ExportFormat> ariaLabel={t('export.format')} testId="export-format" value={settings.format} onChange={(format) => patch({ format })} options={[{ key: 'wav', label: t('export.wav') }, { key: 'mp3', label: t('export.mp3') }]} />
        <div className="mt-3">
          {settings.format === 'wav' ? (
            <Choice<`${WavBits}`> ariaLabel={t('export.bits')} testId="export-bits" value={`${settings.wavBits}`} onChange={(bits) => patch({ wavBits: Number(bits) as WavBits })} options={[{ key: '16', label: t('export.bits16') }, { key: '24', label: t('export.bits24') }]} />
          ) : (
            <Choice<`${Mp3Bitrate}`> ariaLabel={t('export.bitrate')} testId="export-bitrate" value={`${settings.mp3Kbps}`} onChange={(kbps) => patch({ mp3Kbps: Number(kbps) as Mp3Bitrate })} options={MP3_BITRATES.map((kbps) => ({ key: `${kbps}` as `${Mp3Bitrate}`, label: `${kbps} kbps` }))} />
          )}
        </div>
        <p className="text-xs text-cdc-muted mt-3" data-testid="export-estimate">{t('export.estimate', { length: formatTime(outSeconds), size: megabytes(size) })}</p>
        {settings.format === 'mp3' && <p className="text-xs text-cdc-muted mt-1">{t('export.mp3Note')}</p>}
      </Panel></fieldset>

      <fieldset disabled={run.running} className="min-w-0"><Panel title={t('export.loudness')} hint={t('export.loudnessHint')}>
        <Toggle testId="limiter" disabled={normalize} checked={params.limiter || normalize} label={t('export.limiter')} hint={t('export.limiterHint')} onChange={(on) => studio.updateParams({ limiter: on })} />
        <Toggle testId="normalize" checked={normalize} label={t('export.normalize')} hint={t('export.normalizeHint')} onChange={(on) => patch({ normalizeLufs: on ? LOUDNESS_TARGETS[0] : null })} />
        {normalize && (
          <div className="mt-2">
            <Choice<`${LoudnessTarget}`> ariaLabel={t('export.target')} testId="export-target" value={`${settings.normalizeLufs}` as `${LoudnessTarget}`} onChange={(value) => patch({ normalizeLufs: Number(value) })} options={LOUDNESS_TARGETS.map((target) => ({ key: `${target}` as `${typeof target}`, label: `${target} LUFS` }))} />
          </div>
        )}
      </Panel></fieldset>

      <div className="md:col-span-2 rounded-card border border-cdc-border bg-cdc-surface shadow-card p-4 md:p-5">
        {run.running ? (
          <div role="status" aria-live="polite" data-testid="export-progress">
            <div className="flex items-center gap-2 text-sm font-bold text-cdc-ink"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t(`export.stage.${run.stage ?? 'render'}`)}</div>
            <div className="h-2 rounded-full bg-cdc-bg border border-cdc-border mt-3 overflow-hidden">
              <div className={`h-full bg-cdc-primary ${run.fraction === null ? 'w-1/3 animate-pulse' : ''}`} style={run.fraction === null ? undefined : { width: `${Math.round(run.fraction * 100)}%` }} />
            </div>
            <button type="button" className={`${toolSecondaryButton} mt-3 !py-2`} onClick={exporter.cancel} data-testid="export-cancel"><X className="w-4 h-4" aria-hidden />{t('export.cancel')}</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={toolPrimaryButton} onClick={exporter.start} data-testid="export-start"><Download className="w-4 h-4" aria-hidden />{t('export.start', { format: settings.format.toUpperCase() })}</button>
            <p className="text-xs text-cdc-muted flex-1 min-w-[200px]">{t('export.privacy')}</p>
          </div>
        )}
        {run.error && <p role="alert" className="text-sm text-red-600 dark:text-red-300 mt-3" data-testid="export-error">{t('export.failed')}</p>}
        {run.stats && run.stats.targetLufs !== null && run.stats.lufsAfter !== null && run.stats.lufsAfter < run.stats.targetLufs - 1 && (
          <p className="text-sm text-amber-700 dark:text-amber-300 mt-3" role="note" data-testid="export-limited">{t('export.limitedNote', { target: run.stats.targetLufs, result: run.stats.lufsAfter.toFixed(1) })}</p>
        )}
        {run.stats && (
          <dl className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-2 text-center" data-testid="export-result">
            {([
              ['resultFile', run.fileName ?? ''],
              ['resultLoudness', lufsText(run.stats.lufsAfter)],
              ['resultPeak', run.stats.peakDb === null ? '—' : `${run.stats.peakDb.toFixed(1)} dBFS`],
              ['resultGain', `${run.stats.gainDb > 0 ? '+' : ''}${run.stats.gainDb.toFixed(1)} dB`],
            ] as const).map(([key, value]) => (
              <div key={key} className="rounded-xl bg-cdc-bg border border-cdc-border py-2 px-2 min-w-0">
                <dt className="text-[11px] font-bold uppercase tracking-wide text-cdc-muted">{t(`export.${key}`)}</dt>
                <dd className="text-sm font-extrabold tabular-nums text-cdc-ink truncate" data-testid={key}>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
