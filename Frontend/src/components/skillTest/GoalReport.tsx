/**
 * Free diagnostic, step 3 - the report: level, then per skill area strong / improve / gap (with a tip when it is not strong).
 * The MAIN action builds the personal Lego syllabus from the gaps (see useSyllabusLauncher.ts); the 7-day free trial stays as a secondary
 * button (it opens the platform for a week, it does not build the syllabus); "change the goal" and "take it again" are plain links.
 */
import { CheckCircle2, Loader2, Sparkles } from 'lucide-react';
import { useTranslation } from 'next-i18next';
import type { GoalDiagnosticReport } from '../../services/skillDiagnosticService';
import { allAreasStrong } from './handoffNote';

const statusStyle = { strong: 'bg-emerald-500', improve: 'bg-amber-500', gap: 'bg-rose-500' } as const;
const statusKey = { strong: 'statusStrong', improve: 'statusImprove', gap: 'statusGap' } as const;

interface Props {
  report: GoalDiagnosticReport;
  busy: boolean;
  trialMessage: string | null;
  onBuild: () => void;
  onTrial: () => void;
  onRetake: () => void;
  onChangeGoal: () => void;
}

export default function GoalReport({ report, busy, trialMessage, onBuild, onTrial, onRetake, onChangeGoal }: Props) {
  const { t } = useTranslation('skillTest');
  const focus = [...report.gaps, ...report.improve];
  // Nothing to fix: the button and its note promise a deepening syllabus instead of one "from my gaps".
  const deepen = allAreasStrong(report);

  return (
    <div>
      <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-6">
        <p className="blog-heading-safe text-xs font-semibold uppercase tracking-wide text-cdc-muted">{report.goal}</p>
        <h2 className="mt-2 text-2xl font-bold text-cdc-ink">{t(`level${report.level}`)}</h2>
        <p className="mt-1 text-sm text-cdc-muted">{t('scoreOf', { correct: report.correct, total: report.total, percent: report.percent })}</p>
      </section>

      <section className="mt-6" aria-label={t('skillsTitle')}>
        <h3 className="text-sm font-bold text-cdc-ink">{t('skillsTitle')}</h3>
        <ul className="mt-3 space-y-4">
          {report.skills.map((skill) => (
            <li key={skill.skill}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-cdc-ink">{skill.label}</span>
                <span className="shrink-0 text-xs font-semibold text-cdc-muted">{t(statusKey[skill.status])} · {skill.percent}%</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-cdc-primary-soft">
                <div className={`h-full rounded-full ${statusStyle[skill.status]}`} style={{ width: `${skill.percent}%` }} />
              </div>
              {skill.tip && <p className="mt-1.5 text-xs text-cdc-muted"><span className="font-semibold text-cdc-ink">{t('tipLabel')}</span> {skill.tip}</p>}
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4">
          <h3 className="text-sm font-bold text-cdc-ink">{t('strengthsTitle')}</h3>
          <p className="mt-2 text-sm text-cdc-muted">{report.strengths.length ? report.strengths.join(', ') : t('noStrengths')}</p>
        </div>
        <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4">
          <h3 className="text-sm font-bold text-cdc-ink">{t('goal.report.improveTitle')}</h3>
          <p className="mt-2 text-sm text-cdc-muted">{report.improve.length ? report.improve.join(', ') : t('goal.report.noImprove')}</p>
        </div>
        <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4">
          <h3 className="text-sm font-bold text-cdc-ink">{t('gapsTitle')}</h3>
          <p className="mt-2 text-sm text-cdc-muted">{report.gaps.length ? report.gaps.join(', ') : t('noGaps')}</p>
        </div>
      </div>

      <section className="mt-8 rounded-2xl border border-cdc-primary bg-cdc-primary-soft p-6 text-center">
        <button type="button" onClick={onBuild} className="inline-flex items-center justify-center gap-2 rounded-lg bg-cdc-primary px-6 py-3 text-sm font-bold text-white transition-opacity hover:opacity-90" data-testid="build-syllabus">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          {deepen ? t('goal.report.ctaBuildDeep') : t('goal.report.ctaBuild')}
        </button>
        <p className="mt-3 text-xs text-cdc-muted">{deepen ? t('goal.report.ctaAllStrong') : t('goal.report.ctaFocus', { areas: focus.join(', ') })}</p>
      </section>

      <section className="mt-4 rounded-2xl border border-cdc-border bg-cdc-surface p-5 text-center">
        <button type="button" disabled={busy} onClick={onTrial} className="inline-flex items-center justify-center gap-2 rounded-lg border border-cdc-border bg-cdc-bg px-5 py-2.5 text-sm font-semibold text-cdc-ink transition-colors hover:border-cdc-primary disabled:opacity-60" data-testid="start-trial">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          {t('ctaTrial')}
        </button>
        <p className="mt-2 text-xs text-cdc-muted">{t('goal.report.trialNote')}</p>
        {trialMessage && <p role="alert" className="mt-3 text-sm font-medium text-rose-700">{trialMessage}</p>}
      </section>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-center">
        <button type="button" onClick={onChangeGoal} className="text-sm font-medium text-cdc-muted underline-offset-4 hover:text-cdc-ink hover:underline">{t('goal.change')}</button>
        <button type="button" onClick={onRetake} className="text-sm font-medium text-cdc-muted underline-offset-4 hover:text-cdc-ink hover:underline">{t('retake')}</button>
      </div>
    </div>
  );
}
