// The one ILLUSTRATIVE preview left on the canvas: the list of automatic e-mails the student would receive
// (plan, reminders, progress, exam result, QR certificate, access notice). Progress is real now (PlanProgress.tsx);
// the mailer is not built yet - nothing here is sent - so this block keeps its "Next stage · preview" badge and a
// note saying so. No e-mail addresses appear anywhere.
import { useTranslation } from 'next-i18next';
import { Mail } from 'lucide-react';
import type { DemoCanvas } from '../../../services/aiaDemoService';
import CanvasBlock from './CanvasBlock';

const MAIL_ITEMS = ['plan', 'reminder', 'progress', 'exam', 'certificate', 'expiry'] as const;

export default function PreviewBlocks({ canvas }: { canvas: DemoCanvas }) {
  const { t } = useTranslation('aiaDemo');
  if (!canvas.plan || canvas.modules.length === 0) return null;
  const firstDay = canvas.modules[0]?.startDay ?? 1;
  // "three days before the access ends" - never earlier than day 1
  const expiryDay = Math.max(1, canvas.plan.calendarDays - 3);

  return (
    <CanvasBlock testId="preview-mail" icon={Mail} title={t('preview.mail.title')} emptyText="" filled badge={t('preview.badge')}>
      <div className="aia-in space-y-3">
        <ul className="space-y-2">
          {MAIL_ITEMS.map((key) => (
            <li key={key} data-mail={key} className="flex gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] px-3.5 py-3">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">{t(`preview.mail.items.${key}.name`)}</p>
                <p className="text-xs leading-relaxed text-slate-400">{t(`preview.mail.items.${key}.when`, { day: key === 'reminder' ? firstDay : expiryDay })}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-[11px] leading-relaxed text-slate-500">{t('preview.note')}</p>
      </div>
    </CanvasBlock>
  );
}
