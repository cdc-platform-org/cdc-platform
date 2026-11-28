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
        <ul className="grid gap-2 sm:grid-cols-2">
          {MAIL_ITEMS.map((key) => (
            <li key={key} data-mail={key} className="flex gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-aia-violet/[0.16] text-aia-violet-soft">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">{t(`preview.mail.items.${key}.name`)}</p>
                <p className="text-xs leading-relaxed text-aia-mute">{t(`preview.mail.items.${key}.when`, { day: key === 'reminder' ? firstDay : expiryDay })}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-[11px] leading-relaxed text-aia-faint">{t('preview.note')}</p>
      </div>
    </CanvasBlock>
  );
}
