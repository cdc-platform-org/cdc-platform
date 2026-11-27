// Two ILLUSTRATIVE previews of the next product stage, computed from the canvas only: a progress
// tracker (modules done, schedule adherence, exam readiness, the study days of week one) and the
// list of automatic e-mails the student would receive (plan, reminders, progress, exam result, QR
// certificate, access notice). Nothing here is saved, tracked or sent - personal Lego plans have no
// saved progress and no mailer yet - so both blocks carry a "Next stage · preview" badge and a note
// saying the values are illustrative. No e-mail addresses appear anywhere.
import { useTranslation } from 'next-i18next';
import { Check, Mail, TrendingUp } from 'lucide-react';
import type { DemoCanvas } from '../../../services/aiaDemoService';
import CanvasBlock from './CanvasBlock';

// Sample numbers derived from the plan: the first module is done and the schedule is kept.
export function previewNumbers(canvas: DemoCanvas) {
  const total = canvas.modules.length;
  const done = Math.min(1, total);
  const dpw = canvas.profile?.daysPerWeek ?? 0;
  const studyDays = new Set<number>();
  for (let k = 1; k <= dpw; k++) studyDays.add(Math.floor(((k - 1) * 7) / dpw) + 1);
  return {
    total,
    done,
    adherence: 100,
    readiness: total === 0 ? 0 : Math.round((done / total) * 100),
    studyDays,
    firstDay: canvas.modules[0]?.startDay ?? 1,
    // "three days before the access ends" - never earlier than day 1
    expiryDay: Math.max(1, (canvas.plan?.calendarDays ?? 1) - 3),
  };
}

const MAIL_ITEMS = ['plan', 'reminder', 'progress', 'exam', 'certificate', 'expiry'] as const;

export default function PreviewBlocks({ canvas }: { canvas: DemoCanvas }) {
  const { t } = useTranslation('aiaDemo');
  if (!canvas.plan || canvas.modules.length === 0) return null;
  const n = previewNumbers(canvas);
  const badge = t('preview.badge');
  // The plan counts days from its first day, not weekdays, so the first week is shown as day 1-7 (the same in every language).
  const weekdays = Array.from({ length: 7 }, (_, i) => String(i + 1));

  return (
    <div className="grid gap-4 md:grid-cols-2" data-testid="previews">
      <CanvasBlock testId="preview-progress" icon={TrendingUp} title={t('preview.progress.title')} emptyText="" filled badge={badge}>
        <div className="aia-in space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-slate-400">{t('preview.progress.modules')}</span>
              <span className="font-semibold text-white" data-testid="preview-modules">{t('preview.progress.of', { done: n.done, total: n.total })}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
              <div className="h-full rounded-full bg-gradient-to-r from-teal-400 to-indigo-400" style={{ width: `${n.total ? (n.done / n.total) * 100 : 0}%` }} />
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-2">
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3">
              <dt className="text-[11px] text-slate-500">{t('preview.progress.adherence')}</dt>
              <dd className="mt-0.5 text-sm font-medium text-white" data-testid="preview-adherence">{n.adherence}% · <span className="text-teal-300">{t('preview.progress.onTrack')}</span></dd>
            </div>
            <div className="rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3">
              <dt className="text-[11px] text-slate-500">{t('preview.progress.readiness')}</dt>
              <dd className="mt-0.5 text-sm font-medium text-white" data-testid="preview-readiness">{n.readiness}%</dd>
            </div>
          </dl>
          <div>
            <p className="mb-2 text-[11px] text-slate-500">{t('preview.progress.week')}</p>
            <ul className="flex items-center justify-between gap-1.5">
              {weekdays.map((name, i) => {
                const study = n.studyDays.has(i + 1);
                const done = study && i + 1 === Math.min(...Array.from(n.studyDays));
                return (
                  <li key={name + i} data-study={study ? 'true' : 'false'} className="flex flex-1 flex-col items-center gap-1">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full border text-[10px] ${done ? 'border-teal-400 bg-teal-500 text-[#090C12]' : study ? 'border-teal-400/50 text-teal-200' : 'border-white/10 text-slate-600'}`}>
                      {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : study ? '•' : ''}
                    </span>
                    <span className="text-[10px] text-slate-500">{name}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">{t('preview.note')}</p>
        </div>
      </CanvasBlock>

      <CanvasBlock testId="preview-mail" icon={Mail} title={t('preview.mail.title')} emptyText="" filled badge={badge}>
        <div className="aia-in space-y-3">
          <ul className="space-y-2">
            {MAIL_ITEMS.map((key) => (
              <li key={key} data-mail={key} className="flex gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">{t(`preview.mail.items.${key}.name`)}</p>
                  <p className="text-xs leading-relaxed text-slate-400">{t(`preview.mail.items.${key}.when`, { day: key === 'reminder' ? n.firstDay : n.expiryDay })}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[11px] leading-relaxed text-slate-500">{t('preview.note')}</p>
        </div>
      </CanvasBlock>
    </div>
  );
}
