// The REAL progress block of the student's saved plan (it replaces the illustrative preview): a vector
// ring with the progress percentage (the share of completed modules, computed by the server - not the
// exam-readiness score of the courses), modules done out of total, the study days of the first week from
// the schedule, and the two plan actions: pause / resume (the plan and every module stay exactly as
// they are; the buttons keep their visible text, the demo script names them) and "new diagnostic" (the
// plan moves to the archive after a confirmation).
import { useTranslation } from 'next-i18next';
import { Pause, Play, RefreshCcw, TrendingUp } from 'lucide-react';
import type { DemoCanvas } from '../../../services/aiaDemoService';
import type { PlanInfo } from '../../../services/aiaPlanService';
import { progressOf, studyDaysOfWeekOne } from '../planProgress';
import ProgressRing from '../art/ProgressRing';
import CanvasBlock from './CanvasBlock';

interface Props {
  canvas: DemoCanvas;
  plan: PlanInfo;
  onPause: () => void;
  onResume: () => void;
  onNewDiagnostic: () => void;
}

const BUTTON = 'inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70';

export default function PlanProgress({ canvas, plan, onPause, onResume, onNewDiagnostic }: Props) {
  const { t } = useTranslation('aiaDemo');
  const { done, total } = progressOf(canvas.modules);
  const studyDays = studyDaysOfWeekOne(canvas.profile?.daysPerWeek);
  const paused = plan.status === 'PAUSED';
  const completed = plan.status === 'COMPLETED';
  // The plan counts days from its first day, not weekdays, so the first week is shown as day 1-7 (the same in every language).
  const weekdays = Array.from({ length: 7 }, (_, i) => String(i + 1));

  return (
    <CanvasBlock testId="plan-progress" icon={TrendingUp} title={t('progress.title')} emptyText="" filled>
      <div className="aia-in space-y-4" data-status={plan.status.toLowerCase()}>
        <div className="flex items-center gap-5">
          <ProgressRing percent={plan.progressPercent} size={112}>
            <span data-testid="progress-percent" className="text-2xl font-bold tracking-tight text-white">{plan.progressPercent}%</span>
          </ProgressRing>
          <div className="min-w-0 flex-1 space-y-3">
            <span data-testid="progress-status" className={`inline-block rounded-full border px-3 py-1 text-[11px] font-semibold ${paused ? 'border-amber-300/40 bg-amber-300/10 text-amber-200' : completed ? 'border-aia-cyan/40 bg-aia-cyan/15 text-aia-cyan-soft' : 'border-aia-violet/35 bg-aia-violet/[0.15] text-aia-violet-soft'}`}>
              {t(`progress.status.${plan.status.toLowerCase()}`)}
            </span>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-aia-mute">{t('progress.modules')}</span>
                <span className="shrink-0 whitespace-nowrap font-semibold text-white" data-testid="progress-modules">{t('progress.of', { done, total })}</span>
              </div>
              <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={plan.progressPercent} aria-label={t('progress.percent')} className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                <div className="h-full rounded-full bg-gradient-to-r from-aia-cyan via-aia-violet to-aia-magenta transition-[width] duration-500" style={{ width: `${plan.progressPercent}%` }} />
              </div>
            </div>
          </div>
        </div>

        {paused && <p data-testid="progress-paused-note" className="rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] px-3.5 py-3 text-xs leading-relaxed text-amber-100/90">{t('progress.pausedText')}</p>}
        {completed && <p data-testid="progress-completed-note" className="rounded-2xl border border-aia-cyan/25 bg-aia-cyan/[0.07] px-3.5 py-3 text-xs leading-relaxed text-cyan-50/90">{t('progress.completedText')}</p>}

        {/* the week on the left, the actions on the right (stacked on a phone) */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          {studyDays.size > 0 && (
            <div className="min-w-0 sm:max-w-[320px] sm:flex-1">
              <p className="mb-2 text-[11px] font-medium text-aia-faint">{t('progress.week')}</p>
              <ul className="flex items-center justify-between gap-1.5">
                {weekdays.map((name, i) => {
                  const study = studyDays.has(i + 1);
                  return (
                    <li key={name} data-study={study ? 'true' : 'false'} className="flex flex-1 flex-col items-center gap-1">
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full border text-[10px] ${study ? 'border-transparent bg-gradient-to-br from-aia-cyan to-aia-violet text-aia-night shadow-[0_4px_12px_-4px_rgba(34,211,238,0.7)]' : 'border-white/10 text-aia-faint'}`}>
                        {study ? <span className="h-1.5 w-1.5 rounded-full bg-aia-night" /> : ''}
                      </span>
                      <span className="text-[10px] text-aia-faint">{name}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {!completed &&
              (paused ? (
                <button type="button" onClick={onResume} data-testid="plan-resume" className={`${BUTTON} border-transparent bg-gradient-to-r from-aia-cyan to-aia-violet text-aia-night shadow-[0_8px_22px_-8px_rgba(34,211,238,0.7)] hover:brightness-110`}>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  {t('progress.resume')}
                </button>
              ) : (
                <button type="button" onClick={onPause} data-testid="plan-pause" className={`${BUTTON} border-white/[0.16] bg-white text-aia-night hover:bg-white/90`}>
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  {t('progress.pause')}
                </button>
              ))}
            <button type="button" onClick={onNewDiagnostic} data-testid="plan-new-diagnostic" className={`${BUTTON} border-white/[0.14] bg-white/[0.05] text-aia-ink hover:bg-white/[0.1]`}>
              <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('progress.newDiagnostic')}
            </button>
          </div>
        </div>
      </div>
    </CanvasBlock>
  );
}
