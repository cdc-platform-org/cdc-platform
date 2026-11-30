/**
 * /dashboard/tools/cnc-dxf: Photo to CNC DXF.
 * A portrait photo becomes laser-ready contours: wood / plywood stencil with bridges, or leather / acrylic engrave + cut
 * layers. Live vector preview (server-traced, debounced) with detail / smoothing sliders; .dxf and .svg download.
 * Access, the free demo (one watermarked preview) and credits are enforced by Backend routes/cncDxf.ts; this page only
 * shows them. Controls: src/components/tools/cncDxf/CncControls.tsx. Copy: public/locales/<lang>/cncDxf.json.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Download, FileCheck2, ImagePlus, Loader2, Scissors, Sparkles } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import ToolShell, { ToolPageHeader, toolPrimaryButton, toolSecondaryButton } from '../../../src/components/tools/ToolShell';
import DigitalToolAccessGate from '../../../src/components/tools/DigitalToolAccessGate';
import ToolUsageRules from '../../../src/components/tools/ToolUsageRules';
import CncControls from '../../../src/components/tools/cncDxf/CncControls';
import CreditCost from '../../../src/components/aiCredits/CreditCost';
import CreditMeter from '../../../src/components/aiCredits/CreditMeter';
import { useAiCredits } from '../../../src/components/aiCredits/useAiCredits';
import { splitCountdown } from '../../../src/components/aiCredits/aiCreditCosts';
import { isCreditsExhausted } from '../../../src/services/aiCreditsService';
import { getAiToolSubscriptionState } from '../../../src/services/aiToolSubscriptionService';
import {
  DEFAULT_CNC_SETTINGS, cncErrorCode, downloadText, generateCnc, previewCnc,
  type CncFiles, type CncPreview, type CncSettings,
} from '../../../src/services/cncDxfService';

const PREVIEW_DELAY_MS = 450;

function CncDxfTool() {
  const { t } = useTranslation('cncDxf');
  const { t: tc } = useTranslation('aiCredits');
  const credits = useAiCredits();
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [settings, setSettings] = useState<CncSettings>(DEFAULT_CNC_SETTINGS);
  const [preview, setPreview] = useState<CncPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const [demoUsed, setDemoUsed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<'dxf' | 'ai' | null>(null);
  const [files, setFiles] = useState<CncFiles | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    getAiToolSubscriptionState('cnc-dxf').then((s) => { if (active) setDemo(s.source === 'TRIAL'); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  const message = useCallback((err: unknown): string => {
    if (isCreditsExhausted(err)) {
      const left = (err as { response?: { data?: { resetsInSeconds?: number } } }).response?.data?.resetsInSeconds ?? credits.secondsLeft;
      return tc('exhausted', splitCountdown(left));
    }
    switch (cncErrorCode(err)) {
      case 'INVALID_IMAGE': return t('errorInvalidImage');
      case 'TOO_COMPLEX': return t('errorTooComplex');
      case 'AI_UNAVAILABLE': return t('errorAiUnavailable');
      case 'CONSENT_REQUIRED': return t('errorConsent');
      case 'TRIAL_NO_DOWNLOAD': return t('errorNoDownload');
      case 'TOOL_LOCKED': case 'TRIAL_LIMIT_REACHED': case 'TRIAL_EXPIRED': return t('errorDemoUsed');
      default: return t('errorGeneric');
    }
  }, [credits.secondsLeft, t, tc]);

  const runPreview = useCallback(async (file: File, current: CncSettings) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPreviewBusy(true);
    setError(null);
    try {
      setPreview(await previewCnc(file, current, controller.signal));
      if (demo) setDemoUsed(true);
    } catch (err) {
      if (controller.signal.aborted || (err as { code?: string })?.code === 'ERR_CANCELED') return;
      setError(message(err));
      if (['TOOL_LOCKED', 'TRIAL_LIMIT_REACHED', 'TRIAL_EXPIRED'].includes(cncErrorCode(err) ?? '')) setDemoUsed(true);
    } finally {
      if (abortRef.current === controller) setPreviewBusy(false);
    }
  }, [demo, message]);

  // Live preview: re-trace shortly after the photo or a slider changes. The free demo has ONE preview, run by a button.
  useEffect(() => {
    if (!photo || demo) return undefined;
    const timer = setTimeout(() => { void runPreview(photo, settings); }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [photo, settings, demo, runPreview]);

  const onPick = (file: File | undefined) => {
    if (!file) return;
    setFiles(null);
    setPreview(null);
    setError(null);
    setPhoto(file);
    setPhotoUrl(URL.createObjectURL(file));
  };

  const generate = async (ai: boolean) => {
    if (!photo) return;
    if (ai && !consent) { setError(t('errorConsent')); return; }
    setBusy(ai ? 'ai' : 'dxf');
    setError(null);
    try {
      setFiles(await generateCnc(photo, settings, ai));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
      void credits.refresh();
    }
  };

  const previewSrc = useMemo(() => (preview ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : null), [preview]);
  const metered = !!credits.status?.metered;

  return (
    <ToolShell>
      <Head><title>{t('title')}</title></Head>
      <ToolPageHeader icon={Scissors} accent="cyan" title={t('title')} subtitle={t('subtitle')} />
      {metered && <div className="mb-5"><CreditMeter status={credits.status} secondsLeft={credits.secondsLeft} /></div>}
      {demo && <p className="mb-5 rounded-xl border border-cyan-200 bg-cyan-50 dark:bg-cyan-950/30 dark:border-cyan-900 px-4 py-3 text-sm text-cyan-900 dark:text-cyan-200">{t('demoNote')}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
          <div>
            <p className="mb-1 text-sm font-black text-slate-900 dark:text-white">{t('photoLabel')}</p>
            <p className="mb-3 text-xs text-slate-500">{t('photoHint')}</p>
            <input ref={pickerRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => onPick(e.target.files?.[0])} data-testid="cnc-photo-input" />
            <button type="button" onClick={() => pickerRef.current?.click()} className={`${toolSecondaryButton} w-full`}>
              <ImagePlus className="w-4 h-4" aria-hidden />{photo ? t('changePhoto') : t('choosePhoto')}
            </button>
            {photoUrl && <img src={photoUrl} alt="" className="mt-3 max-h-40 rounded-xl border border-slate-200 dark:border-slate-700 object-contain" />}
          </div>
          <CncControls settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} heightMm={preview?.heightMm ?? null} disabled={busy !== null} />
        </section>

        <section className="space-y-4">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-sm font-black text-slate-900 dark:text-white">{t('previewTitle')}</h2>
              {previewBusy && <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />{t('previewBusy')}</span>}
            </div>
            <div className="flex min-h-[260px] items-center justify-center rounded-2xl bg-slate-50 dark:bg-slate-950 p-2">
              {previewSrc ? <img src={previewSrc} alt={t('previewTitle')} className="max-h-[520px] w-full object-contain" data-testid="cnc-preview" /> : <p className="px-6 text-center text-sm text-slate-500">{t('previewEmpty')}</p>}
            </div>
            {preview && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>{t('statsLine', { contours: preview.stats.contours, bridges: preview.stats.bridges, cut: preview.stats.cutLengthMm, engrave: preview.stats.engraveLengthMm })}</span>
                <span className="inline-flex items-center gap-3"><span><i className="mr-1 inline-block h-2 w-4 rounded bg-rose-600 align-middle" />{t('legendCut')}</span><span><i className="mr-1 inline-block h-2 w-4 rounded bg-blue-600 align-middle" />{t('legendEngrave')}</span></span>
              </div>
            )}
            {preview?.watermarked && <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">{t('previewWatermark')}</p>}
            {demo && photo && (
              <button type="button" className={`${toolPrimaryButton} mt-4`} disabled={previewBusy || demoUsed} onClick={() => photo && runPreview(photo, settings)}>
                {previewBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}{t('runPreview')}
              </button>
            )}
          </div>

          {!demo && (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
              <div className="flex flex-wrap gap-3">
                <button type="button" className={toolPrimaryButton} disabled={!photo || busy !== null} onClick={() => generate(false)} data-testid="cnc-generate">
                  {busy === 'dxf' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <FileCheck2 className="w-4 h-4" aria-hidden />}
                  {busy === 'dxf' ? t('generating') : <>{t('generateDxf')}<CreditCost action="cnc-dxf.vector" metered={metered} /></>}
                </button>
                <button type="button" className={toolSecondaryButton} disabled={!photo || busy !== null || !consent} onClick={() => generate(true)} data-testid="cnc-generate-ai">
                  {busy === 'ai' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
                  {busy === 'ai' ? t('generating') : <>{t('generateAi')}<CreditCost action="cnc-dxf.ai-portrait" metered={metered} /></>}
                </button>
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>{t('aiConsent')}<span className="block text-slate-500">{t('aiHint')}</span></span>
              </label>
            </div>
          )}

          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

          {files && (
            <div className="rounded-3xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 p-5" data-testid="cnc-ready">
              <h2 className="text-base font-black text-emerald-900 dark:text-emerald-200">{t('readyTitle')}</h2>
              <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-300">{t('readyHint', { w: Math.round(files.widthMm), h: Math.round(files.heightMm) })}</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button type="button" className={toolPrimaryButton} onClick={() => downloadText(files.dxf, files.filenames.dxf, 'application/dxf')}><Download className="w-4 h-4" aria-hidden />{t('downloadDxf')}</button>
                <button type="button" className={toolSecondaryButton} onClick={() => downloadText(files.svg, files.filenames.svg, 'image/svg+xml')}><Download className="w-4 h-4" aria-hidden />{t('downloadSvg')}</button>
              </div>
            </div>
          )}
        </section>
      </div>
      <ToolUsageRules toolKey="cnc-dxf" className="mt-8" />
    </ToolShell>
  );
}

export default function CncDxfPage() {
  return (
    <ProtectedRoute>
      <ToolErrorBoundary>
        <DigitalToolAccessGate toolKey="cnc-dxf"><CncDxfTool /></DigitalToolAccessGate>
      </ToolErrorBoundary>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'cncDxf', 'aiCredits'])) },
});
