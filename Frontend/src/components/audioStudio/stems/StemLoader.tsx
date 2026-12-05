/**
 * The empty state of the stem mixer: bring your own stems (a folder exported from Demucs, Ultimate Vocal Remover, a DAW...).
 * Every chosen file is matched to a mixer row from its name; the user can change a row or skip a file. The files are
 * opened inside this tab and never uploaded. The AI separation panel (AiStemsPanel.tsx) is the other way in.
 * Not here: decoding / limits (import.ts), the filename guesser (stemNames.ts).
 */
import { useRef, useState, type ReactNode } from 'react';
import { FolderOpen, Loader2, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton, toolSecondaryButton } from '../../tools/ToolShell';
import type { StemErrorCode, StemStudio } from '../hooks/useStemStudio';
import { Panel } from '../ui';
import { maxStemSeconds } from './import';
import { assignFiles } from './stemNames';
import { TRACK_KEYS, type TrackKey } from './types';

const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac';

interface Row { file: File; key: TrackKey | null }

export default function StemLoader({ stems, aiPanel }: { stems: StemStudio; aiPanel?: ReactNode }) {
  const { t } = useTranslation('audioStudioPro');
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const busy = stems.status === 'loading';

  const pick = (list: FileList | null) => {
    const files = Array.from(list ?? []).slice(0, TRACK_KEYS.length);
    if (files.length === 0) return;
    const keys = assignFiles(files.map((file) => file.name));
    setRows(files.map((file, i) => ({ file, key: keys[i] })));
  };

  const chosen = rows.filter((row) => row.key !== null);
  const duplicates = new Set(chosen.map((r) => r.key)).size !== chosen.length;
  const canOpen = chosen.length > 0 && !duplicates && !busy;
  const code: StemErrorCode | null = stems.errorCode;

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="stem-loader">
      <Panel title={t('loader.title')} hint={t('loader.hint')}>
        <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} data-testid="stem-files" onChange={(event) => { pick(event.target.files); event.target.value = ''; }} />
        <button type="button" className={toolSecondaryButton} disabled={busy} onClick={() => input.current?.click()} data-testid="stem-choose"><FolderOpen className="w-4 h-4" aria-hidden />{t('loader.choose')}</button>

        {rows.length > 0 && (
          <ul className="mt-4 space-y-2" data-testid="stem-assignments">
            {rows.map((row, index) => (
              <li key={`${row.file.name}-${index}`} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="flex-1 min-w-[10rem] truncate font-bold text-cdc-ink" title={row.file.name}>{row.file.name}</span>
                <select
                  value={row.key ?? ''}
                  aria-label={t('loader.assign', { name: row.file.name })}
                  data-testid={`stem-assign-${index}`}
                  onChange={(event) => setRows((current) => current.map((r, i) => (i === index ? { ...r, key: (event.target.value || null) as TrackKey | null } : r)))}
                  className="min-h-[44px] rounded-xl border border-cdc-border bg-cdc-surface px-3 text-sm font-bold text-cdc-ink"
                >
                  <option value="">{t('loader.skip')}</option>
                  {TRACK_KEYS.map((key) => <option key={key} value={key}>{t(`stems.names.${key}`)}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
        {duplicates && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="stem-duplicate">{t('stems.errors.DUPLICATE')}</p>}
        {rows.length > 0 && (
          <button type="button" className={`${toolPrimaryButton} mt-4`} disabled={!canOpen} onClick={() => void stems.load(chosen.map((r) => ({ key: r.key as TrackKey, file: r.file })))} data-testid="stem-open">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
            {busy && stems.progress ? t('loader.loading', { done: stems.progress.done, total: stems.progress.total }) : t('loader.open')}
          </button>
        )}
        {code && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="stem-load-error">{t(`stems.errors.${code}`, { minutes: Math.round(maxStemSeconds() / 60) })}</p>}
        <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"><ShieldCheck className="w-4 h-4" aria-hidden />{t('loader.privacy')}</p>
        <p className="text-xs text-cdc-muted mt-2">{t('loader.limits', { minutes: Math.round(maxStemSeconds() / 60) })}</p>
      </Panel>
      {aiPanel}
    </div>
  );
}
