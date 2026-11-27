// Block 2 of the live canvas: the student's profile and schedule - goal, the adjacent AI
// tool worth learning next, free days and minutes, and (once both are known) the
// duration, the total study time and the recommended package. The duration and the
// package are computed by the server from the numbers, not by the model; a package
// is only ever NAMED here (Pay-as-you-go 7 or 14 days, or monthly), never priced.
import { useTranslation } from 'next-i18next';
import { CalendarClock, Sparkles, UserRound } from 'lucide-react';
import type { DemoCanvas } from '../../../services/aiaDemoService';
import CanvasBlock from './CanvasBlock';

type Translate = (key: string) => string;

export function formatMinutes(total: number, t: Translate): string {
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  if (h === 0) return `${m} ${t('units.min')}`;
  return m === 0 ? `${h} ${t('units.h')}` : `${h} ${t('units.h')} ${m} ${t('units.min')}`;
}

function Fact({ label, value, testId }: { label: string; value: string | number | null; testId?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-900/60 px-3 py-2.5" data-testid={testId}>
      <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-semibold text-slate-100">{value ?? '—'}</dd>
    </div>
  );
}

export default function ProfileBlock({ profile, plan }: Pick<DemoCanvas, 'profile' | 'plan'>) {
  const { t } = useTranslation('aiaDemo');
  const tr = t as unknown as Translate;
  const filled = Boolean(profile && (profile.goal || profile.adjacentTool || profile.daysPerWeek || profile.minutesPerSession));
  return (
    <CanvasBlock testId="canvas-profile" icon={UserRound} title={t('canvas.profile.title')} emptyText={t('canvas.profile.empty')} filled={filled}>
      <dl className="aia-in grid gap-2 sm:grid-cols-2">
        <Fact label={t('canvas.profile.goal')} value={profile?.goal ?? null} testId="profile-goal" />
        <Fact label={t('canvas.profile.adjacent')} value={profile?.adjacentTool ?? null} />
        <Fact label={t('canvas.profile.days')} value={profile?.daysPerWeek ?? null} />
        <Fact label={t('canvas.profile.minutes')} value={profile?.minutesPerSession ?? null} />
      </dl>
      {plan && (
        <div data-testid="plan" className="aia-in mt-3 rounded-xl border border-cyan-400/30 bg-gradient-to-br from-cyan-400/10 to-indigo-500/10 p-3 sm:p-4">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <CalendarClock className="mx-auto h-4 w-4 text-cyan-300" aria-hidden="true" />
              <p className="mt-1 text-2xl font-extrabold text-white" data-testid="plan-days">{plan.calendarDays}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t('canvas.profile.duration')}</p>
            </div>
            <div>
              <p className="mt-5 text-lg font-extrabold text-white sm:text-2xl">{formatMinutes(plan.totalMinutes, tr)}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t('canvas.profile.total')}</p>
            </div>
            <div>
              <p className="mt-5 text-2xl font-extrabold text-white">{plan.sessions}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t('canvas.profile.sessions')}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-400">{t('canvas.profile.package')}</span>
            <span data-testid="plan-package" data-package={plan.package} className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-cyan-400 to-indigo-500 px-3 py-1 text-xs font-bold text-slate-950">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t(`canvas.packages.${plan.package}`)}
            </span>
          </div>
        </div>
      )}
    </CanvasBlock>
  );
}
