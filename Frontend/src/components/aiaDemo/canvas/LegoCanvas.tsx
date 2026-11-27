// The right-hand side of the Aia stage demo: the live "Lego course builder". Four
// blocks, filled from the JSON canvas that Aia returns while she talks - entry
// diagnostic, profile + schedule, the module cards, and the final step (proctored
// exam -> QR certificate + digital passport). Before anything is filled each block
// shows a quiet skeleton, so the screen already looks complete.
import { useTranslation } from 'next-i18next';
import { Blocks, Flag, QrCode, ShieldCheck, Contact, ChevronRight } from 'lucide-react';
import type { DemoCanvas, DemoModule } from '../../../services/aiaDemoService';
import CanvasBlock from './CanvasBlock';
import DiagnosticBlock from './DiagnosticBlock';
import ModuleCard from './ModuleCard';
import ProfileBlock from './ProfileBlock';

interface Props {
  canvas: DemoCanvas;
  onAskModule: (module: DemoModule, question: string) => Promise<string>;
}

export default function LegoCanvas({ canvas, onAskModule }: Props) {
  const { t } = useTranslation('aiaDemo');
  const finale = [
    { icon: ShieldCheck, label: t('canvas.finale.exam') },
    { icon: QrCode, label: t('canvas.finale.certificate') },
    { icon: Contact, label: t('canvas.finale.passport') },
  ];

  return (
    <div data-testid="lego-canvas" className="flex flex-col gap-4">
      <h2 className="flex items-center gap-2 text-lg font-extrabold text-white sm:text-xl">
        <Blocks className="h-5 w-5 text-cyan-300" aria-hidden="true" />
        {t('canvas.title')}
      </h2>

      <DiagnosticBlock items={canvas.diagnostic} />
      <ProfileBlock profile={canvas.profile} plan={canvas.plan} />

      <CanvasBlock testId="canvas-modules" icon={Blocks} title={t('canvas.modules.title')} emptyText={t('canvas.modules.empty')} filled={canvas.modules.length > 0}>
        <ol className="flex flex-col gap-3">
          {canvas.modules.map((module, i) => (
            <ModuleCard key={`${module.id}-${module.title}`} module={module} index={i} onAsk={onAskModule} />
          ))}
        </ol>
      </CanvasBlock>

      <CanvasBlock testId="canvas-finale" icon={Flag} title={t('canvas.finale.title')} emptyText={t('canvas.finale.empty')} filled={canvas.showFinale}>
        <ol className="aia-in flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {finale.map(({ icon: Icon, label }, i) => (
            <li key={label} className="flex items-center gap-2 sm:flex-1">
              <span className="flex flex-1 items-center gap-2 rounded-xl border border-indigo-300/30 bg-gradient-to-br from-indigo-500/20 to-cyan-400/10 px-3 py-3 text-sm font-bold text-white">
                <Icon className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
                {label}
              </span>
              {i < finale.length - 1 && <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-500 sm:block" aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </CanvasBlock>
    </div>
  );
}
