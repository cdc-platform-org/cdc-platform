// CNC studio: the right-hand column of the text and drawing tabs - live preview (the Pre-Flight panel with CAM lines
// or the realistic material mockup), the free demo's one preview, the "Generate DXF" button with its credit price,
// progress, errors and the ready .zip. The photo tab (CncPortraitStudio.tsx) has its own, with the AI portrait.
// Copy: public/locales/<lang>/cncDxf.json.
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'next-i18next';
import { FileCheck2, Loader2, Sparkles } from 'lucide-react';
import { toolPrimaryButton } from '../ToolShell';
import PreFlightPanel from './PreFlightPanel';
import ZoomPanViewport from './ZoomPanViewport';
import GenerateProgress from './GenerateProgress';
import PreviewSpinner from './PreviewSpinner';
import CncReadyFiles from './CncReadyFiles';
import CreditCost from '../../aiCredits/CreditCost';
import ActionCostNote from '../../aiCredits/ActionCostNote';
import type { CreditStatus } from '../../../services/aiCreditsService';
import type { CncFiles, CncPreset, CncPreview } from '../../../services/cncDxfService';

interface Props {
  preview: CncPreview | null;
  files: CncFiles | null;
  preset: CncPreset;
  previewBusy: boolean;
  /** true = free demo (one preview by button, no files); null = not known yet. */
  demo: boolean | null;
  demoUsed: boolean;
  canPreview: boolean;
  onDemoPreview: () => void;
  busy: boolean;
  onGenerate: () => void;
  metered: boolean;
  creditStatus: CreditStatus | null;
  error: string | null;
  empty: ReactNode;
  /** Extra block under the generate button (the AI sketch panel). */
  children?: ReactNode;
}

export default function CncDesignOutput(p: Props) {
  const { t } = useTranslation('cncDxf');
  const previewSrc = useMemo(() => {
    if (!p.preview || p.preview.geometry) return null;
    if (p.preview.image) return p.preview.image; // the free demo's watermarked PNG
    return p.preview.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(p.preview.svg)}` : null;
  }, [p.preview]);
  const geometry = p.files?.geometry ?? p.preview?.geometry ?? null;
  const stats = p.files?.stats ?? p.preview?.stats ?? null;

  return (
    <section className="space-y-4">
      {geometry && stats ? (
        <div className="relative">
          {p.previewBusy && <PreviewSpinner label={t('previewBusy')} />}
          <PreFlightPanel geometry={geometry} stats={stats} preset={p.preset} />
        </div>
      ) : (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
          <h2 className="mb-3 text-sm font-black text-slate-900 dark:text-white">{t('previewTitle')}</h2>
          <div className="relative flex min-h-[260px] items-center justify-center rounded-2xl bg-slate-50 dark:bg-slate-950 p-2">
            {p.previewBusy && <PreviewSpinner label={t('previewBusy')} />}
            {previewSrc ? (
              <ZoomPanViewport className="w-full"><img src={previewSrc} alt={t('previewTitle')} className="max-h-[520px] w-full object-contain" data-testid="cnc-preview" draggable={false} /></ZoomPanViewport>
            ) : (
              <div className="w-full px-6 py-4 text-center text-sm text-slate-500">{p.empty}</div>
            )}
          </div>
          {p.preview?.watermarked && <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">{t('previewWatermark')}</p>}
          {p.demo && (
            <button type="button" className={`${toolPrimaryButton} mt-4`} disabled={p.previewBusy || p.demoUsed || !p.canPreview} onClick={p.onDemoPreview}>
              {p.previewBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}{t('runPreview')}
            </button>
          )}
        </div>
      )}

      {p.demo === false && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
          <div className="space-y-2">
            <button type="button" className={toolPrimaryButton} disabled={!p.canPreview || p.busy} onClick={p.onGenerate} data-testid="cnc-design-generate">
              {p.busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <FileCheck2 className="w-4 h-4" aria-hidden />}
              {p.busy ? t('generating') : <>{t('generateDxf')}<CreditCost action="cnc-dxf.vector" metered={p.metered} /></>}
            </button>
            <ActionCostNote action="cnc-dxf.vector" status={p.creditStatus} className="block" />
          </div>
          {p.children}
        </div>
      )}

      {p.busy && <GenerateProgress ai={false} />}
      {p.error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300">{p.error}</div>}
      {p.files && <CncReadyFiles files={p.files} />}
    </section>
  );
}
