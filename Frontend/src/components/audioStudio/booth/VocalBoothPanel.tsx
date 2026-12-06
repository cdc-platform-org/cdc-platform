/**
 * The Vocal Booth screen: sing or speak over the backing track and export the combined mix. Backing = the stem mixer's
 * current mix (or a single backing file opened here). Steps: allow the microphone, record a take (optional 3-2-1
 * count-in), set latency compensation and effects, preview, export WAV / MP3. Everything stays in this tab.
 * The recording and effects logic is in booth/ and hooks/useVocalBooth.ts; this file is layout and wiring only.
 */
import { useRef } from 'react';
import { Circle, Headphones, Loader2, Mic, Pause, Play, Square, Trash2, Upload } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton, toolSecondaryButton } from '../../tools/ToolShell';
import { useMixExport } from '../hooks/useMixExport';
import type { StemStudio } from '../hooks/useStemStudio';
import type { VocalBooth } from '../hooks/useVocalBooth';
import MixExportPanel from '../panels/MixExportPanel';
import { formatTime } from '../engine/units';
import { Panel, SliderRow, Toggle } from '../ui';
import { PRESET_IDS, detectPreset, presetIsEmpty } from '../stems/presets';
import { FX_LIMITS } from './effects';
import { LATENCY_LIMITS } from './latency';

const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac';

export default function VocalBoothPanel({ stems, booth }: { stems: StemStudio; booth: VocalBooth }) {
  const { t } = useTranslation('audioStudioPro');
  const backingInput = useRef<HTMLInputElement>(null);
  const exporter = useMixExport(booth.exportMix, stems.songName, 'vocal-mix');
  const ready = stems.status === 'ready';
  const recording = booth.phase === 'recording';
  const counting = booth.phase === 'countdown';
  const active = detectPreset(stems.mix, stems.available);
  const micOn = booth.mic === 'on';

  if (!ready) {
    return (
      <Panel title={t('booth.backingTitle')} hint={t('booth.noBacking')}>
        <input ref={backingInput} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} data-testid="booth-backing-file" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void stems.load([{ key: 'other', file }]);
        }} />
        <button type="button" className={toolPrimaryButton} disabled={stems.status === 'loading'} onClick={() => backingInput.current?.click()} data-testid="booth-choose-backing">
          {stems.status === 'loading' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />}{t('booth.chooseBacking')}
        </button>
        {stems.errorCode && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">{t(`stems.errors.${stems.errorCode}`, { minutes: 6 })}</p>}
        <p className="text-xs text-cdc-muted mt-3">{t('booth.privacy')}</p>
      </Panel>
    );
  }

  const micMessage: Record<string, string> = { DENIED: t('booth.mic.denied'), NO_DEVICE: t('booth.mic.noDevice'), FAILED: t('booth.mic.failed') };

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="vocal-booth">
      <Panel title={t('booth.backingTitle')} hint={t('booth.backingHint', { name: stems.songName })}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('booth.backingTitle')}>
          {PRESET_IDS.filter((id) => !presetIsEmpty(id, stems.available)).map((id) => (
            <button key={id} type="button" aria-pressed={active === id} data-testid={`booth-preset-${id}`} disabled={recording || counting} onClick={() => stems.preset(id)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-bold cursor-pointer transition-colors disabled:opacity-40 ${active === id ? 'bg-cdc-primary text-white border-cdc-primary' : 'bg-cdc-surface text-cdc-ink border-cdc-border hover:border-cdc-primary/40'}`}>
              {t(`stems.presets.${id}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-cdc-muted mt-3">{t('booth.backingNote')}</p>
      </Panel>

      <Panel title={t('booth.micTitle')} hint={t('booth.micHint')}>
        {!micOn ? (
          <>
            <button type="button" className={toolPrimaryButton} onClick={() => void booth.enableMic()} disabled={booth.mic === 'asking'} data-testid="booth-enable-mic">
              {booth.mic === 'asking' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Mic className="w-4 h-4" aria-hidden />}{t('booth.mic.enable')}
            </button>
            {booth.mic in micMessage && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="booth-mic-error">{micMessage[booth.mic]}</p>}
          </>
        ) : (
          <div className="space-y-3">
            {booth.devices.length > 1 && (
              <label className="block text-sm font-bold text-cdc-ink">
                {t('booth.mic.device')}
                <select value={booth.deviceId} onChange={(event) => void booth.enableMic(event.target.value)} disabled={recording} className="mt-1 w-full min-h-[44px] rounded-xl border border-cdc-border bg-cdc-surface px-3 text-sm" data-testid="booth-device">
                  {booth.devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t('booth.mic.unnamed', { n: i + 1 })}</option>)}
                </select>
              </label>
            )}
            <div>
              <div className="text-xs font-bold text-cdc-muted mb-1">{t('booth.mic.level')}</div>
              <div className="h-3 rounded-full bg-cdc-bg border border-cdc-border overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(booth.level * 100)} aria-label={t('booth.mic.level')} data-testid="booth-level">
                <div className={`h-full ${booth.level > 0.95 ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${Math.round(booth.level * 100)}%` }} />
              </div>
            </div>
            <Toggle testId="booth-monitor" checked={booth.monitor} onChange={booth.setMonitor} disabled={recording}
              label={<span className="inline-flex items-center gap-1.5"><Headphones className="w-4 h-4" aria-hidden />{t('booth.mic.monitor')}</span>} hint={t('booth.mic.monitorHint')} />
          </div>
        )}
      </Panel>

      <div className="lg:col-span-2 rounded-card border border-cdc-border bg-cdc-surface shadow-card p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          {recording ? (
            <button type="button" className={`${toolPrimaryButton} !bg-red-600 hover:!bg-red-700`} onClick={() => void booth.stopRecording()} data-testid="booth-stop"><Square className="w-4 h-4" aria-hidden />{t('booth.stop')}</button>
          ) : (
            <button type="button" className={toolPrimaryButton} onClick={() => void (counting ? booth.stopRecording() : booth.record())} disabled={booth.phase === 'previewing' || booth.measuring} data-testid="booth-record">
              <Circle className="w-4 h-4 fill-current" aria-hidden />{counting ? t('booth.cancel') : t('booth.record')}
            </button>
          )}
          <Toggle testId="booth-countdown" checked={booth.countdownOn} onChange={booth.setCountdownOn} label={t('booth.countdown')} disabled={recording || counting} />
          <span className="flex-1" />
          <span className="tabular-nums font-extrabold text-cdc-ink text-sm" data-testid="booth-time">{formatTime(booth.phase === 'idle' ? stems.position : booth.position)} <span className="text-cdc-muted font-bold">/ {formatTime(stems.duration)}</span></span>
        </div>
        {counting && <p className="mt-3 text-5xl font-black text-cdc-primary-ink tabular-nums" role="status" data-testid="booth-count">{booth.countdown || ''}</p>}
        {recording && <p className="mt-3 text-sm font-bold text-red-600 inline-flex items-center gap-2" role="status" data-testid="booth-recording"><Circle className="w-3 h-3 fill-current animate-pulse" aria-hidden />{t('booth.recording')}</p>}
        {booth.error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="booth-error">{t(`booth.errors.${booth.error}`)}</p>}

        {booth.take && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-cdc-border pt-4" data-testid="booth-take">
            <span className="text-sm font-bold text-cdc-ink">{t('booth.take', { length: formatTime(booth.take.durationSec) })}</span>
            <button type="button" className={toolSecondaryButton} onClick={() => void booth.togglePreview()} disabled={recording || counting} data-testid="booth-preview">
              {booth.phase === 'previewing' ? <Pause className="w-4 h-4" aria-hidden /> : <Play className="w-4 h-4" aria-hidden />}{booth.phase === 'previewing' ? t('booth.stopPreview') : t('booth.preview')}
            </button>
            <button type="button" className={toolSecondaryButton} onClick={booth.discardTake} disabled={recording || counting} data-testid="booth-discard"><Trash2 className="w-4 h-4" aria-hidden />{t('booth.discard')}</button>
          </div>
        )}
      </div>

      <Panel title={t('booth.latencyTitle')} hint={t('booth.latencyHint')}>
        <p className="text-sm text-cdc-ink font-bold" data-testid="booth-latency">{t(`booth.latency.${booth.latencySource}`, { ms: booth.latencyMs })}</p>
        <div className="mt-3">
          <SliderRow
            label={t('booth.offset')} valueText={`${booth.offsetMs > 0 ? '+' : ''}${booth.offsetMs} ${t('booth.ms')}`} value={booth.offsetMs}
            min={LATENCY_LIMITS.offsetMinMs} max={LATENCY_LIMITS.offsetMaxMs} step={5} onChange={booth.setOffsetMs} testId="booth-offset"
          />
          <p className="text-xs text-cdc-muted -mt-2 mb-3">{t('booth.offsetHint')}</p>
        </div>
        <button type="button" className={toolSecondaryButton} onClick={() => void booth.measure()} disabled={booth.measuring || recording || counting} data-testid="booth-measure">
          {booth.measuring ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}{booth.measuring ? t('booth.measuring') : t('booth.measure')}
        </button>
        {booth.measureFailed && <p role="alert" className="mt-3 text-sm text-amber-700 dark:text-amber-300" data-testid="booth-measure-failed">{t('booth.measureFailed')}</p>}
      </Panel>

      <Panel title={t('booth.fxTitle')} hint={t('booth.fxHint')}>
        <SliderRow label={t('booth.fx.volume')} valueText={`${Math.round(booth.fx.volume * 100)}%`} value={booth.fx.volume} min={0} max={FX_LIMITS.volumeMax} step={0.05} onChange={(volume) => booth.setFx({ volume })} testId="booth-fx-volume" />
        <Toggle testId="booth-fx-comp" checked={booth.fx.compressor.on} onChange={(on) => booth.setFx({ compressor: { ...booth.fx.compressor, on } })} label={t('booth.fx.compressor')} hint={t('booth.fx.compressorHint')} />
        {booth.fx.compressor.on && <SliderRow label={t('booth.fx.amount')} valueText={`${Math.round(booth.fx.compressor.amount * 100)}%`} value={booth.fx.compressor.amount} min={0} max={1} step={0.05} onChange={(amount) => booth.setFx({ compressor: { ...booth.fx.compressor, amount } })} testId="booth-fx-amount" />}
        <Toggle testId="booth-fx-reverb" checked={booth.fx.reverb.on} onChange={(on) => booth.setFx({ reverb: { ...booth.fx.reverb, on } })} label={t('booth.fx.reverb')} hint={t('booth.fx.reverbHint')} />
        {booth.fx.reverb.on && (
          <>
            <SliderRow label={t('booth.fx.mix')} valueText={`${Math.round(booth.fx.reverb.mix * 100)}%`} value={booth.fx.reverb.mix} min={0} max={1} step={0.05} onChange={(mix) => booth.setFx({ reverb: { ...booth.fx.reverb, mix } })} testId="booth-fx-mix" />
            <SliderRow label={t('booth.fx.size')} valueText={`${booth.fx.reverb.size.toFixed(1)} s`} value={booth.fx.reverb.size} min={FX_LIMITS.reverbSizeMin} max={FX_LIMITS.reverbSizeMax} step={0.1} onChange={(size) => booth.setFx({ reverb: { ...booth.fx.reverb, size } })} testId="booth-fx-size" />
          </>
        )}
      </Panel>

      <div className="lg:col-span-2">
        {booth.take ? <MixExportPanel exporter={exporter} disabled={recording || counting} testPrefix="booth-mix" /> : <p className="text-sm text-cdc-muted" data-testid="booth-export-hint">{t('booth.exportHint')}</p>}
      </div>
    </div>
  );
}
