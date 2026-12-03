// ============================================================
// Saved progress (PostgreSQL) for the selected language pair: per skill the
// number of finished attempts and the average / best score, plus the latest
// mistakes. Reloads whenever the pair changes or an attempt is graded.
// ============================================================
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Progress, getProgress } from '../../services/aiaTeacherService';

interface ProgressPanelProps {
  source: string;
  target: string;
  /** Bumped by the panel after every graded attempt. */
  refreshKey: number;
}

export default function ProgressPanel({ source, target, refreshKey }: ProgressPanelProps) {
  const { t } = useTranslation('languageTeacher');
  const [progress, setProgress] = useState<Progress | null>(null);

  useEffect(() => {
    let cancelled = false;
    getProgress({ sourceLanguage: source, targetLanguage: target })
      .then((p) => !cancelled && setProgress(p))
      .catch(() => !cancelled && setProgress(null));
    return () => {
      cancelled = true;
    };
  }, [source, target, refreshKey]);

  if (!progress) return null;

  return (
    <section className="rounded-xl border border-cdc-border bg-cdc-surface p-3" aria-label={t('progress.title')}>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('progress.title')}</h3>
      {progress.skills.length === 0 ? (
        <p className="text-sm text-cdc-muted">{t('progress.empty')}</p>
      ) : (
        <ul className="flex flex-wrap gap-3 text-sm">
          {progress.skills.map((s) => (
            <li key={s.skill} className="rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-slate-800/60">
              <strong>{t(`skills.${s.skill.toLowerCase()}`)}</strong> · {t('progress.attempts', { count: s.attempts })} · {t('progress.average', { score: s.averageScore ?? 0 })} · {t('progress.best', { score: s.bestScore ?? 0 })}
            </li>
          ))}
        </ul>
      )}
      {progress.recentMistakes.length > 0 && (
        <div className="mt-3">
          <h4 className="text-xs font-bold text-cdc-muted">{t('progress.recentMistakes')}</h4>
          <ul className="mt-1 flex flex-col gap-0.5 text-sm text-cdc-ink">
            {progress.recentMistakes.slice(0, 5).map((m, i) => (
              <li key={i}>
                <span className="text-red-600 line-through">{m.original}</span> → <span className="font-semibold text-emerald-700">{m.correction}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
