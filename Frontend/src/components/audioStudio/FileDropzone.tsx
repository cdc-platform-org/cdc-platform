/**
 * The empty state of the studio: drop a file or pick one. Audio (MP3, WAV, M4A, OGG, FLAC) and the sound of a video
 * (MP4, MOV, WebM). Nothing is uploaded: the file is opened inside this tab. Not here: decoding (engine/decode.ts).
 */
import { useRef, useState, type DragEvent } from 'react';
import { FileAudio, Loader2, ShieldCheck, Upload } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton } from '../tools/ToolShell';
import { maxSeconds } from './engine/decode';
import { LIMITS } from './engine/types';
import type { StudioErrorCode } from './hooks/useAudioStudio';

const ACCEPT = 'audio/*,video/mp4,video/quicktime,video/webm,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.mp4,.mov,.webm';

export default function FileDropzone({ onFile, busy, errorCode, compact = false }: { onFile: (file: File) => void; busy: boolean; errorCode: StudioErrorCode | null; compact?: boolean }) {
  const { t } = useTranslation('audioStudio');
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const pick = (files: FileList | null) => { const file = files?.[0]; if (file && !busy) onFile(file); };
  const onDrop = (event: DragEvent) => { event.preventDefault(); setOver(false); pick(event.dataTransfer.files); };

  return (
    <div>
      <div
        onDragOver={(event) => { event.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        data-testid="dropzone"
        className={`rounded-card border-2 border-dashed text-center transition-colors ${compact ? 'px-4 py-5' : 'px-6 py-12 md:py-16'} ${over ? 'border-cdc-primary bg-cdc-primary-soft' : 'border-cdc-border bg-cdc-surface'}`}
      >
        {!compact && <div className="flex justify-center mb-4 text-cdc-primary-ink">{busy ? <Loader2 className="w-10 h-10 animate-spin" aria-hidden /> : <FileAudio className="w-10 h-10" aria-hidden />}</div>}
        {!compact && <h2 className="text-xl md:text-2xl font-extrabold text-cdc-ink mb-2">{busy ? t('drop.loading') : t('drop.title')}</h2>}
        {!compact && <p className="text-sm text-cdc-muted max-w-xl mx-auto leading-relaxed">{t('drop.hint')}</p>}
        <div className={compact ? '' : 'mt-6'}>
          <button type="button" className={toolPrimaryButton} disabled={busy} onClick={() => input.current?.click()} data-testid="choose-file">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />}
            {compact ? t('drop.another') : t('drop.choose')}
          </button>
          <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} data-testid="file-input" onChange={(event) => { pick(event.target.files); event.target.value = ''; }} />
        </div>
        {!compact && <p className="text-xs text-cdc-muted mt-4">{t('drop.formats')} · {t('drop.limits', { size: Math.round(LIMITS.maxFileBytes / (1024 * 1024)), minutes: Math.round(maxSeconds() / 60) })}</p>}
        {!compact && <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"><ShieldCheck className="w-4 h-4" aria-hidden />{t('privacy')}</p>}
      </div>
      {errorCode && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="load-error">{t(`errors.${errorCode}`, { minutes: Math.round(maxSeconds() / 60), size: Math.round(LIMITS.maxFileBytes / (1024 * 1024)) })}</p>}
    </div>
  );
}
