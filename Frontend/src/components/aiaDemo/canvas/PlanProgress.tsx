// The REAL progress block of the student's saved plan (it replaces the illustrative preview): modules done
// out of total and the progress percentage (the share of completed modules, computed by the server - not the
// exam-readiness score of the courses), the study days of the first week from the schedule, and the two
// plan actions: pause / resume (the plan and every module stay exactly as they are) and "new diagnostic"
// (the plan moves to the archive after a confirmation).
import { useTranslation } from 'next-i18next';
import { Pause, Play, RefreshCcw, TrendingUp } from 'lucide-react';
import type { DemoCanvas } from '../../../services/aiaDemoService';
import type { PlanInfo } from '../../../services/aiaPlanService';
import { progressOf, studyDaysOfWeekOne } from '../planProgress';
import CanvasBlock from './CanvasBlock';

interface Props {
  canvas: DemoCanvas;
  plan: PlanInfo;
  onPause: () => void;
  onResume: () => void;
  onNewDiagnostic: () => void;
}

const BUTTON = 'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60';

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
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-3xl font-semibold tracking-tight text-white" data-testid="progress-percent">{plan.progressPercent}%</p>
            <p className="text-[11px] text-slate-500">{t('progress.percent')}</p>
          </div>
          <span data-testid="progress-status" className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${paused ? 'border-amber-400/40 bg-amber-400/10 text-amber-200' : completed ? 'border-teal-400/40 bg-teal-500/15 text-teal-200' : 'border-indigo-400/30 bg-indigo-500/[0.12] text-indigo-200'}`}>
            {t(`progress.status.${plan.status.toLowerCase()}`)}
          </span>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="text-slate-400">{t('progress.modules')}</span>
            <span className="font-semibold text-white" data-testid="progress-modules">{t('progress.of', { done, total })}</span>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={plan.progressPercent} aria-label={t('progress.percent')} className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-gradient-to-r from-teal-400 to-indigo-400 transition-[width] duration-500" style={{ width: `${plan.progressPercent}%` }} />
          </div>
        </div>

        {paused && <p data-testid="progress-paused-note" className="rounded-2xl border border-amber-400/25 bg-amber-400/[0.06] px-3.5 py-3 text-xs leading-relaxed text-amber-100/90">{t('progress.pausedText')}</p>}
        {completed && <p data-testid="progress-completed-note" className="rounded-2xl border border-teal-400/25 bg-teal-500/[0.06] px-3.5 py-3 text-xs leading-relaxed text-teal-100/90">{t('progress.completedText')}</p>}

        {studyDays.size > 0 && (
          <div>
            <p className="mb-2 text-[11px] text-slate-500">{t('progress.week')}</p>
            <ul className="flex items-center justify-between gap-1.5">
              {weekdays.map((name, i) => {
                const study = studyDays.has(i + 1);
                return (
                  <li key={name} data-study={study ? 'true' : 'false'} className="flex flex-1 flex-col items-center gap-1">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full border text-[10px] ${study ? 'border-teal-400/50 text-teal-200' : 'border-white/10 text-slate-600'}`}>
                      {study ? '•' : ''}
                    </span>
                    <span className="text-[10px] text-slate-500">{name}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {!completed &&
            (paused ? (
              <button type="button" onClick={onResume} data-testid="plan-resume" className={`${BUTTON} border-teal-400/40 bg-teal-500/15 text-teal-200 hover:bg-teal-500/25`}>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {t('progress.resume')}
              </button>
            ) : (
              <button type="button" onClick={onPause} data-testid="plan-pause" className={`${BUTTON} border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]`}>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                {t('progress.pause')}
              </button>
            ))}
          <button type="button" onClick={onNewDiagnostic} data-testid="plan-new-diagnostic" className={`${BUTTON} border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08]`}>
            <RefreshCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {t('progress.newDiagnostic')}
          </button>
        </div>
      </div>
    </CanvasBlock>
  );
}
