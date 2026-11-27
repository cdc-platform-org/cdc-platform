// Block 2 of the live canvas: the student's profile and schedule - goal, the adjacent AI tool worth
// learning next, free days and minutes, and (once both are known) the duration, the total study time
// and the recommended package. The duration and the package are computed by the server from the
// numbers, not by the model; a package is only ever NAMED here (Pay-as-you-go 7 or 14 days, or
// monthly), never priced.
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
    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3" data-testid={testId}>
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-white">{value ?? '—'}</dd>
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
        <div data-testid="plan" className="aia-in mt-3 rounded-2xl border border-teal-400/25 bg-teal-500/[0.05] p-4">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <CalendarClock className="mx-auto h-4 w-4 text-teal-300" aria-hidden="true" />
              <p className="mt-1 text-2xl font-semibold tracking-tight text-white" data-testid="plan-days">{plan.calendarDays}</p>
              <p className="text-[11px] text-slate-400">{t('canvas.profile.duration')}</p>
            </div>
            <div>
              <p className="mt-5 text-lg font-semibold tracking-tight text-white sm:text-2xl">{formatMinutes(plan.totalMinutes, tr)}</p>
              <p className="text-[11px] text-slate-400">{t('canvas.profile.total')}</p>
            </div>
            <div>
              <p className="mt-5 text-2xl font-semibold tracking-tight text-white">{plan.sessions}</p>
              <p className="text-[11px] text-slate-400">{t('canvas.profile.sessions')}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
            <span className="text-xs text-slate-400">{t('canvas.profile.package')}</span>
            <span data-testid="plan-package" data-package={plan.package} className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-500/15 px-3 py-1 text-xs font-semibold text-teal-200">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t(`canvas.packages.${plan.package}`)}
            </span>
          </div>
        </div>
      )}
    </CanvasBlock>
  );
}
