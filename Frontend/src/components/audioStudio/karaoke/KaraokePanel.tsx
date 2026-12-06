/**
 * The Karaoke screen: the lyrics on a 16:9 stage that wipes each word as it is sung, with the song's transport and key/speed
 * under it, the lyrics box (paste, or open an .lrc file), tap-to-sync, a fine-tune shift, and the MP4 export.
 * The song is the stem mixer's (stems.*); the lyrics state is hooks/useKaraoke.ts; drawing is karaoke/render.ts, shared with
 * the video export. This file is layout and wiring only.
 */
import { useEffect, useMemo, useRef } from 'react';
import { Download, FileUp, Loader2, Maximize2, Pause, Play, Square, Trash2, X } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton, toolSecondaryButton } from '../../tools/ToolShell';
import { formatSemitones, formatSpeed, formatTime } from '../engine/units';
import { PITCH_MAX, PITCH_MIN, PITCH_STEP, SPEED_MAX, SPEED_MIN, SPEED_STEP } from '../engine/types';
import type { AiCapabilities } from '../hooks/useAiCapabilities';
import type { Karaoke } from '../hooks/useKaraoke';
import type { StemStudio } from '../hooks/useStemStudio';
import { splitLines } from '../lyrics/model';
import BackingChooser from '../stems/BackingChooser';
import { Panel, SliderRow, Toggle } from '../ui';
import { VIDEO_SIZES } from './videoExport';
import AiSyncPanel from './AiSyncPanel';
import { DEFAULT_THEME, drawKaraokeFrame } from './render';

const iconButton = 'inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-cdc-border bg-cdc-surface text-cdc-ink hover:border-cdc-primary/40 hover:bg-cdc-primary-soft disabled:opacity-40 cursor-pointer transition-colors';
const NUDGES: Array<{ id: string; seconds: number }> = [
  { id: 'm05', seconds: -0.5 }, { id: 'm01', seconds: -0.1 }, { id: 'p01', seconds: 0.1 }, { id: 'p05', seconds: 0.5 },
];

export default function KaraokePanel({ stems, karaoke, capabilities }: { stems: StemStudio; karaoke: Karaoke; capabilities: AiCapabilities }) {
  const { t } = useTranslation('audioStudioPro');
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lrcInput = useRef<HTMLInputElement>(null);
  const loaded = stems.status === 'ready' || stems.status === 'rendering';
  const busy = stems.status === 'rendering' || stems.status === 'loading';
  const tapping = karaoke.tapMode !== 'off';
  // While the AI times the lyrics, the text and the timing are not touched by anything else.
  const locked = tapping || karaoke.ai.running;
  const { lyrics, showChords, songTime, chordsFor } = karaoke;

  // The screen is redrawn every animation frame from the mixer's clock: no React render per frame.
  const emptyText = t('karaoke.emptyScreen');
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return undefined;
    let frame = 0;
    const tick = () => {
      const now = songTime();
      drawKaraokeFrame(ctx, el.width, el.height, { lyrics, songTime: now, title: stems.songName, chord: showChords ? chordsFor(now) : null, emptyText }, DEFAULT_THEME);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [loaded, lyrics, showChords, songTime, chordsFor, stems.songName, emptyText]);

  // Space / Enter taps while syncing (a button would also react to them, so the tap button listens to the pointer only).
  const tapRef = useRef(karaoke.tap);
  tapRef.current = karaoke.tap;
  useEffect(() => {
    if (!tapping) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' && event.key !== 'Enter') return;
      event.preventDefault();
      if (!event.repeat) tapRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tapping]);

  const rows = useMemo(() => splitLines(karaoke.text), [karaoke.text]);
  const nextToTap = karaoke.tapMode === 'word' ? rows.flat()[karaoke.tapCount] : rows[karaoke.tapCount]?.join(' ');

  if (!loaded) return <BackingChooser stems={stems} hint={t('karaoke.noSong')} testPrefix="karaoke" />;

  const error = karaoke.error ? t(`karaoke.errors.${karaoke.error}`) : null;
  const videoError = karaoke.video.error ? t(`karaoke.video.errors.${karaoke.video.error}`) : null;
  const percent = Math.round(karaoke.video.fraction * 100);

  return (
    <div data-testid="karaoke">
      <div ref={stage} className="rounded-card overflow-hidden border border-cdc-border shadow-card bg-black">
        <canvas ref={canvas} width={VIDEO_SIZES.landscape.width} height={VIDEO_SIZES.landscape.height} className="block w-full h-auto aspect-video" role="img" aria-label={t('karaoke.screenLabel')} data-testid="karaoke-canvas" />
      </div>

      <div className="rounded-card border border-cdc-border bg-cdc-surface shadow-card p-3 md:p-4 my-4">
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('stems.transport')}>
          <button type="button" className={`${iconButton} !bg-cdc-primary !text-white !border-cdc-primary px-4 gap-2 font-bold`} disabled={busy} onClick={stems.togglePlay} data-testid="karaoke-play" aria-label={stems.playing ? t('stems.pause') : t('stems.play')}>
            {stems.playing ? <Pause className="w-5 h-5" aria-hidden /> : <Play className="w-5 h-5" aria-hidden />}
            <span className="hidden sm:inline">{stems.playing ? t('stems.pause') : t('stems.play')}</span>
          </button>
          <button type="button" className={iconButton} disabled={busy} onClick={stems.stop} aria-label={t('stems.stop')} title={t('stems.stop')} data-testid="karaoke-stop"><Square className="w-5 h-5" aria-hidden /></button>
          <span className="tabular-nums font-extrabold text-cdc-ink text-sm px-2" data-testid="karaoke-time">
            {formatTime(stems.position)} <span className="text-cdc-muted font-bold">/ {formatTime(stems.duration)}</span>
          </span>
          <span className="flex-1" />
          <button type="button" className={`${iconButton} gap-2 px-3 text-sm font-bold`} onClick={() => void stage.current?.requestFullscreen?.()} data-testid="karaoke-fullscreen"><Maximize2 className="w-4 h-4" aria-hidden />{t('karaoke.fullscreen')}</button>
          <button type="button" className={`${iconButton} gap-2 px-3 text-sm font-bold`} onClick={stems.clear} data-testid="karaoke-new-song"><Trash2 className="w-4 h-4" aria-hidden />{t('stems.newSong')}</button>
        </div>
        <input
          type="range" min={0} max={Math.max(stems.duration, 0.1)} step={0.1} value={Math.min(stems.position, stems.duration)} disabled={busy}
          onChange={(event) => stems.seek(Number(event.target.value))} aria-label={t('karaoke.seek')} aria-valuetext={formatTime(stems.position)}
          className="w-full h-8 mt-2 accent-cdc-primary cursor-pointer disabled:opacity-50" data-testid="karaoke-seek"
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title={t('karaoke.lyricsTitle')} hint={t('karaoke.lyricsHint')}>
          <textarea
            value={karaoke.text} onChange={(event) => karaoke.setText(event.target.value)} readOnly={locked} rows={8} maxLength={20000}
            placeholder={t('karaoke.lyricsPlaceholder')} aria-label={t('karaoke.lyricsTitle')} data-testid="karaoke-text"
            className="w-full rounded-xl border border-cdc-border bg-cdc-surface p-3 text-sm text-cdc-ink leading-relaxed focus:outline-none focus:ring-2 focus:ring-cdc-primary/40"
          />
          <input ref={lrcInput} type="file" accept=".lrc,.txt,text/plain" className="sr-only" tabIndex={-1} data-testid="karaoke-lrc-file" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void karaoke.importLrc(file);
          }} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={toolSecondaryButton} onClick={() => lrcInput.current?.click()} disabled={locked} data-testid="karaoke-import-lrc"><FileUp className="w-4 h-4" aria-hidden />{t('karaoke.importLrc')}</button>
            <button type="button" className={toolSecondaryButton} onClick={() => karaoke.exportLrc(false)} disabled={!karaoke.synced || locked} data-testid="karaoke-export-lrc"><Download className="w-4 h-4" aria-hidden />{t('karaoke.exportLrc')}</button>
            <button type="button" className={toolSecondaryButton} onClick={() => karaoke.exportLrc(true)} disabled={!karaoke.synced || locked} data-testid="karaoke-export-lrc-words"><Download className="w-4 h-4" aria-hidden />{t('karaoke.exportLrcWords')}</button>
            <button type="button" className={toolSecondaryButton} onClick={karaoke.clearLyrics} disabled={locked || (!karaoke.text && !karaoke.synced)} data-testid="karaoke-clear"><Trash2 className="w-4 h-4" aria-hidden />{t('karaoke.clear')}</button>
          </div>
          {karaoke.synced && <p className="text-xs text-cdc-muted mt-3" data-testid="karaoke-status">{t('karaoke.synced', { lines: lyrics.lines.length, words: karaoke.words })}</p>}
          {karaoke.textChanged && !tapping && <p className="text-xs text-amber-700 dark:text-amber-300 mt-2" data-testid="karaoke-text-changed">{t('karaoke.textChanged')}</p>}
          {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="karaoke-error">{error}</p>}
        </Panel>

        <Panel title={t('karaoke.syncTitle')} hint={t('karaoke.syncHint')}>
          {!tapping ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={toolPrimaryButton} onClick={() => karaoke.startTapping('line')} disabled={busy || karaoke.video.running || karaoke.ai.running} data-testid="karaoke-tap-line">{t('karaoke.tapLine')}</button>
              <button type="button" className={toolSecondaryButton} onClick={() => karaoke.startTapping('word')} disabled={busy || karaoke.video.running || karaoke.ai.running} data-testid="karaoke-tap-word">{t('karaoke.tapWord')}</button>
            </div>
          ) : (
            <div className="space-y-3" data-testid="karaoke-tapping">
              <p className="text-sm text-cdc-muted">{t(karaoke.tapMode === 'word' ? 'karaoke.tapHelpWord' : 'karaoke.tapHelpLine')}</p>
              <p className="text-lg font-black text-cdc-ink break-words" aria-live="polite" data-testid="karaoke-tap-next">{nextToTap ?? '…'}</p>
              <button
                type="button" onPointerDown={(event) => { event.preventDefault(); karaoke.tap(); }} onClick={(event) => event.preventDefault()}
                className={`${toolPrimaryButton} w-full !min-h-[72px] text-xl`} data-testid="karaoke-tap"
              >
                {t('karaoke.tapButton')}
              </button>
              <p className="text-sm font-bold tabular-nums text-cdc-ink" role="status" data-testid="karaoke-tap-progress">{t('karaoke.tapProgress', { done: karaoke.tapCount, total: karaoke.tapsTotal })}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={toolSecondaryButton} onClick={karaoke.undoTap} disabled={karaoke.tapCount === 0} data-testid="karaoke-tap-undo">{t('karaoke.tapUndo')}</button>
                <button type="button" className={toolSecondaryButton} onClick={karaoke.finishTapping} disabled={karaoke.tapCount === 0} data-testid="karaoke-tap-finish">{t('karaoke.tapFinish')}</button>
                <button type="button" className={toolSecondaryButton} onClick={karaoke.cancelTapping} data-testid="karaoke-tap-cancel"><X className="w-4 h-4" aria-hidden />{t('karaoke.tapCancel')}</button>
              </div>
            </div>
          )}
          <div className="mt-5 border-t border-cdc-border pt-4">
            <div className="text-sm font-bold text-cdc-ink">{t('karaoke.nudgeTitle')}</div>
            <p className="text-xs text-cdc-muted leading-relaxed mb-2">{t('karaoke.nudgeHint')}</p>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('karaoke.nudgeTitle')}>
              {NUDGES.map((n) => (
                <button key={n.id} type="button" className={`${iconButton} px-3 text-sm font-bold tabular-nums`} disabled={!karaoke.synced || locked} onClick={() => karaoke.nudge(n.seconds)} data-testid={`karaoke-nudge-${n.id}`}>
                  {n.seconds > 0 ? '+' : '−'}{Math.abs(n.seconds)} s
                </button>
              ))}
              <span className="text-xs text-cdc-muted tabular-nums" data-testid="karaoke-offset">{t('karaoke.offset', { value: `${karaoke.offset > 0 ? '+' : karaoke.offset < 0 ? '−' : ''}${Math.abs(karaoke.offset).toFixed(1)}` })}</span>
            </div>
          </div>
        </Panel>

        <AiSyncPanel stems={stems} karaoke={karaoke} capabilities={capabilities} />

        <Panel title={t('stems.pitchTitle')} hint={t('karaoke.pitchHint')}>
          <fieldset disabled={busy || tapping} className="min-w-0 disabled:opacity-50">
            <SliderRow
              label={t('stems.key')} valueText={formatSemitones(stems.requested.semitones)} ariaValueText={t('stems.keyAria', { value: formatSemitones(stems.requested.semitones) })}
              value={stems.requested.semitones} min={PITCH_MIN} max={PITCH_MAX} step={PITCH_STEP} onChange={(semitones) => stems.setRequested({ semitones })} testId="karaoke-key"
            />
            <SliderRow
              label={t('stems.speed')} valueText={formatSpeed(stems.requested.speed)} value={stems.requested.speed}
              min={SPEED_MIN} max={SPEED_MAX} step={SPEED_STEP} onChange={(speed) => stems.setRequested({ speed })} testId="karaoke-speed"
            />
          </fieldset>
          <p className="text-xs text-cdc-muted mt-1 leading-relaxed" role="status" data-testid="karaoke-pitch-status">
            {stems.status === 'rendering' && stems.progress
              ? <span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('stems.rendering', { done: stems.progress.done + 1, total: stems.progress.total })}</span>
              : t('karaoke.chordsFollow')}
          </p>
        </Panel>

        <Panel title={t('karaoke.video.title')} hint={t('karaoke.video.hint')}>
          <Toggle testId="karaoke-chords" checked={showChords} onChange={karaoke.setShowChords} label={t('karaoke.video.chords')} hint={stems.chords ? undefined : t('karaoke.video.chordsPending')} disabled={karaoke.video.running} />
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={toolPrimaryButton} onClick={() => void karaoke.exportVideo('landscape')} disabled={karaoke.video.running || busy || locked || !karaoke.synced} data-testid="karaoke-video-landscape">{t('karaoke.video.landscape')}</button>
            <button type="button" className={toolSecondaryButton} onClick={() => void karaoke.exportVideo('portrait')} disabled={karaoke.video.running || busy || locked || !karaoke.synced} data-testid="karaoke-video-portrait">{t('karaoke.video.portrait')}</button>
          </div>
          {!karaoke.synced && <p className="text-xs text-cdc-muted mt-3">{t('karaoke.video.needLyrics')}</p>}
          {karaoke.video.running && (
            <div className="mt-4" role="status" data-testid="karaoke-video-progress">
              <div className="flex items-center justify-between text-sm font-bold text-cdc-ink mb-1.5"><span className="inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden />{t('karaoke.video.making', { percent })}</span>
                <button type="button" className="underline text-cdc-primary-ink cursor-pointer" onClick={karaoke.cancelVideo} data-testid="karaoke-video-cancel">{t('karaoke.video.cancel')}</button></div>
              <div className="h-2.5 rounded-full bg-cdc-bg border border-cdc-border overflow-hidden"><div className="h-full bg-cdc-primary" style={{ width: `${percent}%` }} /></div>
            </div>
          )}
          {karaoke.video.fileName && <p className="mt-3 text-sm font-bold text-emerald-700 dark:text-emerald-300" role="status" data-testid="karaoke-video-done">{t('karaoke.video.done', { name: karaoke.video.fileName })}</p>}
          {videoError && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="karaoke-video-error">{videoError}</p>}
        </Panel>
      </div>
      <p className="text-xs text-cdc-muted mt-4">{t('karaoke.rightsNote')}</p>
    </div>
  );
}
