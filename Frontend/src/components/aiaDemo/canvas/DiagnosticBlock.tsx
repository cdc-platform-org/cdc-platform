// Block 1 of the live canvas: the entry diagnostic - what the guest already knows (confirmed, so
// those basics are skipped and time is saved), what is partly known and what still has to be
// checked. Filled from the JSON Aia returns. Status colours come from the logo: cyan = known,
// violet = partly, silver = still to check.
import { useTranslation } from 'next-i18next';
import { CheckCircle2, CircleDashed, CircleDot, ClipboardCheck, Zap } from 'lucide-react';
import type { DiagnosticItem } from '../../../services/aiaDemoService';
import CanvasBlock from './CanvasBlock';

const STYLE: Record<DiagnosticItem['status'], { icon: typeof CheckCircle2; tile: string; chip: string; card: string }> = {
  confirmed: { icon: CheckCircle2, tile: 'bg-aia-cyan/15 text-aia-cyan', chip: 'border-aia-cyan/35 bg-aia-cyan/10 text-aia-cyan-soft', card: 'border-aia-cyan/20 bg-aia-cyan/[0.04]' },
  partial: { icon: CircleDot, tile: 'bg-aia-violet/20 text-aia-violet-soft', chip: 'border-aia-violet/35 bg-aia-violet/[0.14] text-aia-violet-soft', card: 'border-white/[0.07] bg-white/[0.03]' },
  gap: { icon: CircleDashed, tile: 'bg-white/[0.07] text-aia-silver', chip: 'border-white/15 bg-white/[0.05] text-aia-silver', card: 'border-white/[0.07] bg-white/[0.03]' },
};

export default function DiagnosticBlock({ items, mode }: { items: DiagnosticItem[]; mode: 'thorough' | 'light' | null }) {
  const { t } = useTranslation('aiaDemo');
  return (
    <CanvasBlock testId="canvas-diagnostic" icon={ClipboardCheck} title={t('canvas.diagnostic.title')} emptyText={t('canvas.diagnostic.empty')} filled={items.length > 0 || mode !== null}>
      {mode && (
        <p data-testid="diagnostic-mode" data-mode={mode} className="aia-in mb-3 inline-flex items-center gap-1.5 rounded-full border border-aia-violet/35 bg-aia-violet/[0.14] px-3 py-1 text-[11px] font-semibold text-aia-violet-soft">
          <Zap className="h-3 w-3" aria-hidden="true" />
          {t(`canvas.diagnostic.mode.${mode}`)}
        </p>
      )}
      <ul className="grid gap-2.5 sm:grid-cols-2">
        {items.map((item, i) => {
          const { icon: Icon, tile, chip, card } = STYLE[item.status];
          return (
            <li key={`${i}-${item.topic}`} data-status={item.status} className={`aia-in flex gap-3 rounded-2xl border p-3.5 ${card}`} style={{ animationDelay: `${i * 70}ms` }}>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tile}`}>
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold text-white">{item.topic}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${chip}`}>{t(`canvas.diagnostic.${item.status}`)}</span>
                  {item.status === 'confirmed' && <span className="rounded-full border border-aia-magenta/35 bg-aia-magenta/[0.12] px-2 py-0.5 text-[10px] font-semibold text-[#F5D0FE]">{t('canvas.diagnostic.saved')}</span>}
                </div>
                {item.note && <p className="mt-1.5 break-words text-xs leading-relaxed text-aia-mute">{item.note}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </CanvasBlock>
  );
}
