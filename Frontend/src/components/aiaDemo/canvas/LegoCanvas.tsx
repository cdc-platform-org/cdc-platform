// The right-hand side of the Aia stage demo: the live "Lego course builder". A course header (goal,
// what was skipped, duration, package), then the blocks filled from the JSON canvas while Aia talks -
// entry diagnostic, profile + schedule, the module cards (tickable once the plan is saved), the final
// step (proctored exam -> QR certificate + digital passport), the REAL progress of the saved plan with
// pause / resume, and one clearly labelled ILLUSTRATIVE preview of the next stage (automatic e-mails).
// Before anything is filled each block shows a quiet skeleton, so the screen already looks complete.
import { useTranslation } from 'next-i18next';
import { Blocks, ChevronRight, Contact, Flag, QrCode, ShieldCheck } from 'lucide-react';
import type { DemoCanvas, DemoLine, DemoModule } from '../../../services/aiaDemoService';
import type { PlanInfo } from '../../../services/aiaPlanService';
import CanvasBlock from './CanvasBlock';
import DiagnosticBlock from './DiagnosticBlock';
import ModuleCard from './ModuleCard';
import PlanProgress from './PlanProgress';
import PreviewBlocks from './PreviewBlocks';
import ProfileBlock from './ProfileBlock';

interface Props {
  canvas: DemoCanvas;
  /** The saved plan, once there is one (progress, pause / resume, tick boxes). */
  plan: PlanInfo | null;
  onAskModule: (module: DemoModule, question: string) => Promise<string>;
  onToggleModule: (module: DemoModule) => void;
  onLoadHistory: (module: DemoModule) => Promise<DemoLine[]>;
  onPause: () => void;
  onResume: () => void;
  onNewDiagnostic: () => void;
}

export default function LegoCanvas({ canvas, plan, onAskModule, onToggleModule, onLoadHistory, onPause, onResume, onNewDiagnostic }: Props) {
  const { t } = useTranslation('aiaDemo');
  const finale = [
    { icon: ShieldCheck, label: t('canvas.finale.exam') },
    { icon: QrCode, label: t('canvas.finale.certificate') },
    { icon: Contact, label: t('canvas.finale.passport') },
  ];
  const skipped = canvas.diagnostic.find((d) => d.status === 'confirmed');
  const showMail = Boolean(canvas.plan) && canvas.modules.length > 0;

  return (
    <div data-testid="lego-canvas" className="flex flex-col gap-4">
      <div data-testid="course-header" className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-5 backdrop-blur-xl sm:p-6">
        <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">{canvas.profile?.goal || t('canvas.title')}</h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 sm:text-[13px]">
          {skipped && <span className="font-medium text-teal-400">✓ {skipped.topic}</span>}
          {skipped && canvas.plan && <span className="text-white/20">·</span>}
          {canvas.plan && <span>{t('canvas.profile.duration')}: {canvas.plan.calendarDays}</span>}
          {canvas.plan && <span className="text-white/20">·</span>}
          {canvas.plan && <span className="font-medium text-slate-200">{t(`canvas.packages.${canvas.plan.package}`)}</span>}
        </p>
      </div>

      <DiagnosticBlock items={canvas.diagnostic} mode={canvas.diagnosticMode} />
      <ProfileBlock profile={canvas.profile} plan={canvas.plan} />

      <CanvasBlock testId="canvas-modules" icon={Blocks} title={t('canvas.modules.title')} emptyText={t('canvas.modules.empty')} filled={canvas.modules.length > 0}>
        <ol className="flex flex-col gap-3">
          {canvas.modules.map((module, i) => (
            // The key is the position + title, not the id: the ids change from "m1" to the saved ones when the plan is
            // saved, and the card (open state, mini chat) must survive that.
            <ModuleCard key={`${i}-${module.title}`} module={module} index={i} defaultOpen={i === 0} onAsk={onAskModule} onToggle={onToggleModule} locked={plan?.status === 'PAUSED'} loadHistory={onLoadHistory} />
          ))}
        </ol>
      </CanvasBlock>

      <CanvasBlock testId="canvas-finale" icon={Flag} title={t('canvas.finale.title')} emptyText={t('canvas.finale.empty')} filled={canvas.showFinale}>
        <ol className="aia-in flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          {finale.map(({ icon: Icon, label }, i) => (
            <li key={label} className="flex items-center gap-2 sm:flex-1">
              <span className="flex flex-1 items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 text-[13px] font-medium text-slate-100">
                <span className="h-2 w-2 shrink-0 rounded-full bg-teal-400" aria-hidden="true" />
                <Icon className="h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
                {label}
              </span>
              {i < finale.length - 1 && <ChevronRight className="hidden h-4 w-4 shrink-0 text-slate-500 sm:block" aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </CanvasBlock>

      {(plan || showMail) && (
        <div className="grid gap-4 md:grid-cols-2" data-testid="plan-blocks">
          {plan && <PlanProgress canvas={canvas} plan={plan} onPause={onPause} onResume={onResume} onNewDiagnostic={onNewDiagnostic} />}
          {showMail && (
            <div className={plan ? '' : 'md:col-span-2'}>
              <PreviewBlocks canvas={canvas} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
