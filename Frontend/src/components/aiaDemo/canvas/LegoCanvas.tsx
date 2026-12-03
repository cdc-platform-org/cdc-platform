// The right-hand side of the Aia stage demo: the live "Lego course builder", laid out like a playlist.
// A hero (brick-stack cover, the goal as a big title, what was skipped / duration / package), then the blocks
// filled from the JSON canvas while Aia talks - entry diagnostic, profile + schedule, the module list
// (tickable once the plan is saved), the final step (proctored exam -> QR certificate + digital passport),
// the REAL progress of the saved plan with pause / resume, and one clearly labelled ILLUSTRATIVE preview of
// the next stage (automatic e-mails). Before anything is filled each block shows a quiet skeleton, so the
// screen already looks complete. The frame of every block is CanvasBlock.tsx, the vector art is in ../art.
import { useTranslation } from 'next-i18next';
import { Blocks, CalendarClock, Check, ChevronRight, Contact, Flag, QrCode, ShieldCheck, Sparkles } from 'lucide-react';
import type { DemoCanvas, DemoLine, DemoModule } from '../../../services/aiaDemoService';
import type { PlanInfo } from '../../../services/aiaPlanService';
import { BrickStack } from '../art/Brick';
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

const META_CHIP = 'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold';

export default function LegoCanvas({ canvas, plan, onAskModule, onToggleModule, onLoadHistory, onPause, onResume, onNewDiagnostic }: Props) {
  const { t } = useTranslation('aiaDemo');
  const finale = [
    { icon: ShieldCheck, label: t('canvas.finale.exam') },
    { icon: QrCode, label: t('canvas.finale.certificate') },
    { icon: Contact, label: t('canvas.finale.passport') },
  ];
  const skipped = canvas.diagnostic.find((d) => d.status === 'confirmed');
  const showMail = Boolean(canvas.plan) && canvas.modules.length > 0;
  const goal = canvas.profile?.goal;

  return (
    <div data-testid="lego-canvas" className="flex flex-col gap-4">
      <div data-testid="course-header" className="relative overflow-hidden rounded-[28px] border border-white/[0.1] bg-gradient-to-br from-aia-violet/45 via-aia-indigo/25 to-aia-panel p-5 shadow-[0_30px_70px_-40px_rgba(139,92,246,0.7)] sm:p-7">
        {/* hero glows: cyan top-right, magenta bottom-left - the logo's two lights */}
        {/* (kept inside the card's box: the blur does the soft edge, nothing sticks out of the page) */}
        <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-48 w-48 rounded-full bg-aia-cyan/20 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 h-40 w-40 rounded-full bg-aia-magenta/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end">
          <BrickStack className="h-24 w-24 shrink-0 drop-shadow-[0_12px_24px_rgba(139,92,246,0.45)] sm:h-32 sm:w-32" />
          <div className="min-w-0">
            {goal && <p className="mb-1.5 text-xs font-semibold tracking-wide text-aia-cyan-soft">{t('canvas.title')}</p>}
            <h2 className="break-words text-[26px] font-extrabold leading-[1.12] tracking-tight text-white sm:text-[34px]">{goal || t('canvas.title')}</h2>
            <p className="mt-3.5 flex flex-wrap items-center gap-2">
              {skipped && (
                <span className={`${META_CHIP} border-aia-cyan/35 bg-aia-cyan/[0.12] text-aia-cyan-soft`}>
                  <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                  {skipped.topic}
                </span>
              )}
              {canvas.plan && (
                <span className={`${META_CHIP} border-white/[0.16] bg-white/[0.07] text-aia-ink`}>
                  <CalendarClock className="h-3.5 w-3.5 text-aia-violet-soft" aria-hidden="true" />
                  {t('canvas.profile.duration')}: {canvas.plan.calendarDays}
                </span>
              )}
              {canvas.plan && (
                <span className={`${META_CHIP} border-transparent bg-gradient-to-r from-aia-cyan to-aia-violet text-aia-night`}>
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {t(`canvas.packages.${canvas.plan.package}`)}
                </span>
              )}
            </p>
          </div>
        </div>
      </div>

      <DiagnosticBlock items={canvas.diagnostic} mode={canvas.diagnosticMode} />
      <ProfileBlock profile={canvas.profile} plan={canvas.plan} />

      <CanvasBlock testId="canvas-modules" icon={Blocks} title={t('canvas.modules.title')} emptyText={t('canvas.modules.empty')} filled={canvas.modules.length > 0}>
        <ol className="flex flex-col gap-2.5">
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
              <span className="flex flex-1 items-center gap-3 rounded-2xl border border-white/[0.09] bg-gradient-to-br from-white/[0.06] to-white/[0.02] px-3.5 py-3 text-[13px] font-semibold text-aia-ink">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-aia-cyan/30 to-aia-violet/30 text-aia-cyan-soft ring-1 ring-white/10">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {label}
              </span>
              {i < finale.length - 1 && <ChevronRight className="hidden h-4 w-4 shrink-0 text-aia-faint sm:block" aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </CanvasBlock>

      {(plan || showMail) && (
        // One column: the real progress (with pause / resume) is the star and gets the full width; the illustrative e-mails follow.
        <div className="flex flex-col gap-4" data-testid="plan-blocks">
          {plan && <PlanProgress canvas={canvas} plan={plan} onPause={onPause} onResume={onResume} onNewDiagnostic={onNewDiagnostic} />}
          {showMail && <PreviewBlocks canvas={canvas} />}
        </div>
      )}
    </div>
  );
}
