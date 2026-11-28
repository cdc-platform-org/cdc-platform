// Block 1 of the live canvas: the entry diagnostic - what the guest already knows (confirmed, so
// those basics are skipped and time is saved), what is partly known and what still has to be
// checked. Filled from the JSON Aia returns.
import { useTranslation } from 'next-i18next';
import { CheckCircle2, CircleDashed, CircleDot, ClipboardCheck } from 'lucide-react';
import type { DiagnosticItem } from '../../../services/aiaDemoService';
import CanvasBlock from './CanvasBlock';

const STYLE: Record<DiagnosticItem['status'], { icon: typeof CheckCircle2; tone: string; chip: string }> = {
  confirmed: { icon: CheckCircle2, tone: 'text-teal-400', chip: 'border-teal-400/30 bg-teal-400/10 text-teal-200' },
  partial: { icon: CircleDot, tone: 'text-amber-300', chip: 'border-amber-400/30 bg-amber-400/10 text-amber-200' },
  gap: { icon: CircleDashed, tone: 'text-slate-400', chip: 'border-white/15 bg-white/[0.04] text-slate-300' },
};

export default function DiagnosticBlock({ items, mode }: { items: DiagnosticItem[]; mode: 'thorough' | 'light' | null }) {
  const { t } = useTranslation('aiaDemo');
  return (
    <CanvasBlock testId="canvas-diagnostic" icon={ClipboardCheck} title={t('canvas.diagnostic.title')} emptyText={t('canvas.diagnostic.empty')} filled={items.length > 0 || mode !== null}>
      {mode && (
        <p data-testid="diagnostic-mode" data-mode={mode} className="aia-in mb-3 inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/[0.12] px-3 py-1 text-[11px] font-semibold text-indigo-200">
          {t(`canvas.diagnostic.mode.${mode}`)}
        </p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((item, i) => {
          const { icon: Icon, tone, chip } = STYLE[item.status];
          return (
            <li key={`${i}-${item.topic}`} data-status={item.status} className="aia-in flex gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3.5" style={{ animationDelay: `${i * 70}ms` }}>
              <Icon className={`mt-0.5 h-[18px] w-[18px] shrink-0 ${tone}`} aria-hidden="true" />
              <div className="min-w-0">
                <p className="break-words text-sm font-medium text-white">{item.topic}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${chip}`}>{t(`canvas.diagnostic.${item.status}`)}</span>
                  {item.status === 'confirmed' && <span className="rounded-full border border-indigo-400/30 bg-indigo-500/[0.12] px-2 py-0.5 text-[10px] font-semibold text-indigo-200">{t('canvas.diagnostic.saved')}</span>}
                </div>
                {item.note && <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-400">{item.note}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </CanvasBlock>
  );
}
