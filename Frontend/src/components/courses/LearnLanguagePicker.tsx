/**
 * The learner's learning language (Georgian or English), chosen before opening a course and changeable any time.
 * Saved in this browser so every course's learn page (titles, video, quiz, notes) starts in it; null = follow the site language.
 * The in-lesson language bar (pages/courses/[id]/learn.tsx) uses the same hook, so both always agree.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';

const KEY = 'cdc.learnLang';

export function useLearnLanguage(): [string | null, (code: string) => void] {
  const [lang, setLang] = useState<string | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(KEY);
      if (saved === 'ka' || saved === 'en') setLang(saved);
    } catch { /* storage blocked: the choice just lasts for this visit */ }
  }, []);
  const choose = useCallback((code: string) => {
    setLang(code);
    // Only ka/en are remembered; the player's other-language pills (de, es…) apply to the current lesson only.
    if (code === 'ka' || code === 'en') {
      try { window.localStorage.setItem(KEY, code); } catch { /* ignore */ }
    }
  }, []);
  return [lang, choose];
}

export default function LearnLanguagePicker({ siteLocale }: { siteLocale?: string }) {
  const { t } = useTranslation('courses');
  const [picked, choose] = useLearnLanguage();
  const current = picked ?? (siteLocale === 'ka' ? 'ka' : 'en');
  return (
    <div role="group" aria-label={t('lessonLang.pickBefore')} className="mb-3 rounded-xl border border-cdc-border bg-cdc-surface p-3" data-testid="learn-language-picker">
      <p className="mb-2 text-xs font-bold text-cdc-ink">{t('lessonLang.pickBefore')}</p>
      <div className="flex gap-2">
        {([['ka', 'ქართული'], ['en', 'English']] as const).map(([code, name]) => (
          <button key={code} type="button" aria-pressed={current === code} onClick={() => choose(code)}
            className={`flex-1 rounded-lg border px-3 py-2 text-sm font-bold cursor-pointer ${current === code ? 'border-cdc-primary bg-cdc-primary-soft text-cdc-primary-ink' : 'border-cdc-border bg-transparent text-cdc-muted hover:text-cdc-ink'}`}>{name}</button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-cdc-muted">{t('lessonLang.changeAnytime')}</p>
    </div>
  );
}
