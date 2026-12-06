/**
 * "Separate with AI": the second way into the stem mixer, next to bringing your own stems. The user picks one finished song,
 * confirms the rights and the upload, and the server's GPU worker splits it into vocals, drums, bass, guitar, piano and the rest.
 * Hidden until the server has the helper switched on; when the worker is down it says so (nothing is charged then).
 * State and the job are hooks/useAiStems.ts; this file is the panel.
 */
import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { Loader2, Music2, Sparkles } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton, toolSecondaryButton } from '../../tools/ToolShell';
import type { AiCapabilities } from '../hooks/useAiCapabilities';
import type { AiStems } from '../hooks/useAiStems';
import type { StemStudio } from '../hooks/useStemStudio';
import { Panel, Toggle } from '../ui';

const ACCEPT = 'audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac';

export default function AiStemsPanel({ ai, capabilities, stems }: { ai: AiStems; capabilities: AiCapabilities; stems: StemStudio }) {
  const { t } = useTranslation('audioStudioPro');
  const input = useRef<HTMLInputElement>(null);
  const caps = capabilities.caps?.stems;
  const balance = capabilities.caps?.balance;
  const { ensure } = capabilities;
  useEffect(() => { ensure(); }, [ensure]);

  // Nothing to offer: not asked yet, no answer (not signed in, offline), or the owner has not switched the helper on.
  if (!caps || caps.reason === 'NOT_CONFIGURED') return null;

  const down = !caps.available;
  const loadingOwn = stems.status === 'loading';
  const failure = ai.failure;
  // A job that is already paid for and can be picked up must not be paid for again: "Try again" is the button then.
  const canStart = !!ai.file && ai.consent && !ai.busy && !down && !loadingOwn && !failure?.canResume;
  const minutes = caps.maxMinutes;

  return (
    <Panel title={<span className="inline-flex items-center gap-2"><Sparkles className="w-4 h-4 text-cdc-primary" aria-hidden />{t('ai.stems.title')}</span>} hint={t('ai.stems.hint')}>
      <div data-testid="ai-stems-panel">
        {down ? (
          <p role="status" className="rounded-xl border border-amber-300/60 bg-amber-50 dark:bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200" data-testid="ai-stems-unavailable">
            {t('ai.stems.unavailable')}
          </p>
        ) : (
          <>
            <input
              ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} data-testid="ai-stems-file"
              onChange={(event) => { ai.choose(event.target.files?.[0] ?? null); event.target.value = ''; }}
            />
            <button type="button" className={toolSecondaryButton} disabled={ai.busy} onClick={() => input.current?.click()} data-testid="ai-stems-choose">
              <Music2 className="w-4 h-4" aria-hidden />{ai.file ? t('ai.stems.change') : t('ai.stems.choose')}
            </button>
            {ai.file && <p className="mt-2 text-sm font-bold text-cdc-ink truncate" title={ai.file.name} data-testid="ai-stems-name">{ai.file.name}</p>}
            <p className="mt-2 text-xs text-cdc-muted">{t('ai.stems.limits', { minutes, mb: caps.maxUploadMb })}</p>

            <div className="mt-3">
              <Toggle checked={ai.consent} onChange={ai.setConsent} disabled={ai.busy} testId="ai-stems-consent" label={t('ai.consent')} hint={t('ai.consentHint')} />
            </div>

            <p className="mt-2 text-sm font-bold text-cdc-ink" data-testid="ai-stems-cost">
              {balance?.free ? t('ai.costFree') : t('ai.cost', { credits: caps.credits, balance: balance?.totalAvailable ?? 0 })}
            </p>
            {caps.busy && !ai.busy && <p className="mt-1 text-xs text-cdc-muted" data-testid="ai-stems-queue">{t('ai.stems.queue')}</p>}

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className={toolPrimaryButton} disabled={!canStart} onClick={() => void ai.start()} data-testid="ai-stems-start">
                {ai.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
                {t('ai.stems.start')}
              </button>
              {failure?.canResume && !ai.busy && (
                <button type="button" className={toolSecondaryButton} onClick={() => void ai.resume()} data-testid="ai-stems-resume">{t('ai.stems.resume')}</button>
              )}
            </div>
          </>
        )}

        {ai.busy && (
          <div className="mt-4" data-testid="ai-stems-status" role="status" aria-live="polite">
            <p className="text-sm text-cdc-ink">
              {ai.phase === 'sending' && t('ai.stems.sending')}
              {ai.phase === 'working' && t('ai.stems.working', { percent: ai.percentDone })}
              {ai.phase === 'fetching' && t('ai.stems.fetching', { done: ai.fetched.done, total: ai.fetched.total })}
            </p>
            <div
              role="progressbar" aria-label={t('ai.stems.title')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={ai.phase === 'working' ? ai.percentDone : undefined}
              className="mt-2 h-2 rounded-full bg-cdc-border overflow-hidden" data-testid="ai-stems-progress"
            >
              <div className={`h-full bg-cdc-primary transition-all ${ai.phase === 'sending' ? 'w-1/6 animate-pulse' : ''}`} style={ai.phase === 'sending' ? undefined : { width: `${ai.phase === 'fetching' ? Math.round((ai.fetched.done / Math.max(1, ai.fetched.total)) * 100) : ai.percentDone}%` }} />
            </div>
            <p className="mt-2 text-xs text-cdc-muted">{t('ai.stems.stayHint')}</p>
          </div>
        )}

        {failure && !ai.busy && (
          <div role="alert" className="mt-4 text-sm text-red-600 dark:text-red-300" data-testid="ai-stems-error">
            <p>{t(`ai.stems.errors.${failure.code}`, { minutes, mb: caps.maxUploadMb })}</p>
            {failure.refunded && <p className="mt-1 font-bold" data-testid="ai-stems-refunded">{t('ai.refunded')}</p>}
            {failure.code === 'CREDITS_EXHAUSTED' && <Link href="/dashboard/ai-credits" className="mt-1 inline-block font-bold underline" data-testid="ai-credits-link">{t('ai.getCredits')}</Link>}
          </div>
        )}
      </div>
    </Panel>
  );
}
