/**
 * "Auto-sync with AI" in the Karaoke mode: the AI listens to the song's vocals and puts times on the pasted lyrics (or writes the
 * lyrics from what it hears when none are pasted). Costs credits; hidden until the server has the helper switched on. The
 * request itself is hooks/useKaraoke.ts (autoSync); the result lands in the same lyrics box and on the same screen as tapping.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, Sparkles } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import { toolPrimaryButton } from '../../tools/ToolShell';
import type { AiCapabilities } from '../hooks/useAiCapabilities';
import type { Karaoke } from '../hooks/useKaraoke';
import type { StemStudio } from '../hooks/useStemStudio';
import { LYRIC_LANGUAGES, defaultLanguage, localeOf, type LyricLanguage } from '../lyrics/aiLyrics';
import { Panel, Toggle } from '../ui';

export default function AiSyncPanel({ stems, karaoke, capabilities }: { stems: StemStudio; karaoke: Karaoke; capabilities: AiCapabilities }) {
  const { t, i18n } = useTranslation('audioStudioPro');
  const [language, setLanguage] = useState<LyricLanguage>(() => defaultLanguage(i18n.language));
  const [consent, setConsent] = useState(false);
  const { ensure, refresh } = capabilities;
  useEffect(() => { ensure(); }, [ensure]);

  const lyrics = capabilities.caps?.lyrics;
  const balance = capabilities.caps?.balance;
  // Nothing to offer: not asked yet, no answer (not signed in, offline), or the owner has not switched the helper on.
  if (!lyrics || !lyrics.available) return null;

  const { ai } = karaoke;
  const loaded = stems.status === 'ready' || stems.status === 'rendering';
  // While the stems are being re-rendered for a new key or speed some are old and some new: wait until they settle.
  const blocked = stems.status !== 'ready' || karaoke.tapMode !== 'off' || karaoke.video.running;
  const canStart = consent && !ai.running && !blocked;
  const hasText = karaoke.text.trim().length > 0;

  const run = async () => {
    await karaoke.autoSync(localeOf(language), lyrics.maxMinutes);
    void refresh(); // the balance changed
  };

  return (
    <Panel title={<span className="inline-flex items-center gap-2"><Sparkles className="w-4 h-4 text-cdc-primary" aria-hidden />{t('ai.lyrics.title')}</span>} hint={t('ai.lyrics.hint')}>
      <div data-testid="ai-sync-panel">
        <label className="block text-sm font-bold text-cdc-ink" htmlFor="ai-sync-language">{t('ai.lyrics.language')}</label>
        <select
          id="ai-sync-language" value={language} disabled={ai.running} onChange={(event) => setLanguage(event.target.value as LyricLanguage)} data-testid="ai-sync-language"
          className="mt-1 min-h-[44px] w-full max-w-xs rounded-xl border border-cdc-border bg-cdc-surface px-3 text-sm font-bold text-cdc-ink"
        >
          {LYRIC_LANGUAGES.map((entry) => <option key={entry.key} value={entry.key}>{entry.native ?? t('ai.lyrics.languageAuto')}</option>)}
        </select>
        <p className="mt-2 text-xs text-cdc-muted">{hasText ? t('ai.lyrics.modeAlign') : t('ai.lyrics.modeWrite')}</p>

        <div className="mt-3">
          <Toggle checked={consent} onChange={setConsent} disabled={ai.running} testId="ai-sync-consent" label={t('ai.consent')} hint={t('ai.consentHint')} />
        </div>
        <p className="mt-2 text-sm font-bold text-cdc-ink" data-testid="ai-sync-cost">
          {balance?.free ? t('ai.costFree') : t('ai.cost', { credits: lyrics.credits, balance: balance?.totalAvailable ?? 0 })}
        </p>
        {!loaded && <p className="mt-1 text-xs text-cdc-muted">{t('ai.lyrics.needSong')}</p>}

        <button type="button" className={`${toolPrimaryButton} mt-4`} disabled={!canStart} onClick={() => void run()} data-testid="ai-sync-start">
          {ai.running ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
          {ai.running ? t('ai.lyrics.running') : t('ai.lyrics.start')}
        </button>

        {ai.outcome && !ai.running && (
          <p role="status" className="mt-3 text-sm text-cdc-ink" data-testid="ai-sync-result">
            {ai.outcome.mode === 'aligned' ? t('ai.lyrics.doneAligned', { matched: ai.outcome.matched, total: ai.outcome.total }) : t('ai.lyrics.doneWritten', { words: ai.outcome.total })}
          </p>
        )}
        {ai.error && !ai.running && (
          <div role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300" data-testid="ai-sync-error">
            <p>{t(`ai.lyrics.errors.${ai.error}`, { minutes: lyrics.maxMinutes })}</p>
            {ai.error === 'CREDITS_EXHAUSTED' && <Link href="/dashboard/ai-credits" className="mt-1 inline-block font-bold underline" data-testid="ai-sync-credits-link">{t('ai.getCredits')}</Link>}
          </div>
        )}
      </div>
    </Panel>
  );
}
