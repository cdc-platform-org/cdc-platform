/**
 * Photo to CNC DXF studio (the CAM tool UI), shared by /dashboard/tools/cnc-dxf and the standalone app /dxf
 * (dxf.cdc.org.ge, see middleware.ts; there ToolChromeContext drops the CDC header and footer).
 * A portrait photo becomes CAM-ready vectors on the CUT (red) and ENGRAVE (blue) layers for four materials (wood /
 * plywood, leather / acrylic, metal / plasma, CNC V-carve), with outer cut offset, mirror mode, dust filter and node
 * optimisation; live server-traced preview, a Pre-Flight view over plywood / walnut / black acrylic with CAM
 * statistics, and DXF R2000 + DXF R12 + SVG downloads. AI portrait mode redraws the photo first (credits).
 * Access, the free demo (one watermarked preview) and credits are enforced by Backend routes/cncDxf.ts; the UI only
 * shows them; the pages wrap it in ProtectedRoute + DigitalToolAccessGate. Controls: src/components/tools/cncDxf/CncControls.tsx; Pre-Flight: PreFlightPanel.tsx; credits header:
 * src/components/aiCredits/CreditBalanceBar.tsx. Zoom/pan: ZoomPanViewport.tsx; progress: GenerateProgress.tsx; local file
 * history: CncHistory.tsx. The ecosystem auto-trial (ToolAccessGate) is a full studio whose actions spend wallet credits.
 * Big photos are shrunk to 2048 px in the browser before any upload (utils/downscaleImage.ts), then cropped / turned
 * (PhotoCropper.tsx) and, unless switched off, get a white background in the browser (utils/removeBackground.ts).
 * Ready files: CncReadyFiles.tsx (one .zip, started automatically after a generate, plus single files).
 * Copy: public/locales/<lang>/cncDxf.json.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import { useTranslation } from 'next-i18next';
import { Crop, FileCheck2, ImagePlus, Loader2, PlayCircle, RotateCcw, Scissors, Sparkles } from 'lucide-react';
import ToolShell, { ToolPageHeader, toolPrimaryButton, toolSecondaryButton } from '../ToolShell';
import ToolUsageRules from '../ToolUsageRules';
import { useStandaloneChrome } from '../ToolChromeContext';
import CncControls from './CncControls';
import PreFlightPanel from './PreFlightPanel';
import ZoomPanViewport from './ZoomPanViewport';
import GenerateProgress from './GenerateProgress';
import CncHistory, { rememberCncFiles } from './CncHistory';
import CreditCost from '../../aiCredits/CreditCost';
import CreditBalanceBar from '../../aiCredits/CreditBalanceBar';
import ActionCostNote from '../../aiCredits/ActionCostNote';
import { useAiCredits } from '../../aiCredits/useAiCredits';
import { MONTHLY_CREDITS } from '../../aiCredits/aiCreditCosts';
import { isCreditsExhausted } from '../../../services/aiCreditsService';
import { getAiToolSubscriptionState } from '../../../services/aiToolSubscriptionService';
import {
  DEFAULT_CNC_SETTINGS, applyPreset, cncErrorCode, generateCnc, previewCnc, stencilToFile,
  isStencilOnly, type CncFiles, type CncPreset, type CncPreview, type CncSettings,
} from '../../../services/cncDxfService';
import { downscaleImage } from '../../../utils/downscaleImage';
import { whitenBackground } from '../../../utils/removeBackground';
import PhotoCropper, { type CropState } from './PhotoCropper';
import CncReadyFiles, { downloadZip } from './CncReadyFiles';
import VideoEmbed from '../../shared/VideoEmbed';
import { useToolTutorialVideo } from '../useToolTutorialVideo';

const PREVIEW_DELAY_MS = 450;
const LOCKED = ['TOOL_LOCKED', 'TRIAL_LIMIT_REACHED', 'TRIAL_EXPIRED'];

export default function CncDxfStudio() {
  const { t } = useTranslation('cncDxf');
  const { t: tc } = useTranslation('aiCredits');
  const credits = useAiCredits();
  const tutorialVideo = useToolTutorialVideo('cnc-dxf');
  // In the standalone app the shell shows the title and the credit balance (one copy each).
  const standalone = useStandaloneChrome();
  const [original, setOriginal] = useState<File | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [usingStencil, setUsingStencil] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [settings, setSettings] = useState<CncSettings>(DEFAULT_CNC_SETTINGS);
  const [preview, setPreview] = useState<CncPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  // null until the access state is known: no automatic preview may spend the free demo's one preview before that.
  const [demo, setDemo] = useState<boolean | null>(null);
  // The ecosystem auto-trial pays with wallet credits even without a paid pass, so its prices are shown too.
  const [ecoTrial, setEcoTrial] = useState(false);
  const [demoUsed, setDemoUsed] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<'dxf' | 'ai' | null>(null);
  const [files, setFiles] = useState<CncFiles | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  // Photo flow: picked (resized) -> cropped (PhotoCropper) -> photo (white background when whiteBg is on).
  const [picked, setPicked] = useState<File | null>(null);
  const [cropped, setCropped] = useState<File | null>(null);
  const [cropState, setCropState] = useState<CropState | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [whiteBg, setWhiteBg] = useState(true);
  const [bgNote, setBgNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Bumped on every new photo: a generate that returns after the user picked another photo is ignored.
  const photoToken = useRef(0);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    getAiToolSubscriptionState('cnc-dxf').then((s) => { if (active) { setDemo(s.source === 'TRIAL'); setEcoTrial(s.source === 'ECOSYSTEM' && s.ecosystem?.status === 'trial'); } }).catch(() => { if (active) setDemo(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!photo) { setPhotoUrl(null); return undefined; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const message = useCallback((err: unknown): string => {
    if (isCreditsExhausted(err)) return tc('exhausted', { limit: MONTHLY_CREDITS });
    switch (cncErrorCode(err)) {
      case 'INVALID_IMAGE': return t('errorInvalidImage');
      case 'TOO_COMPLEX': return t('errorTooComplex');
      case 'AI_UNAVAILABLE': return t('errorAiUnavailable');
      case 'CONSENT_REQUIRED': return t('errorConsent');
      case 'TRIAL_NO_DOWNLOAD': return t('errorNoDownload');
      case 'VALIDATION': return t('errorValidation');
      case 'TOOL_LOCKED': case 'TRIAL_LIMIT_REACHED': case 'TRIAL_EXPIRED': return t('errorDemoUsed');
      default: break;
    }
    // No code: say what actually happened instead of a bare "something went wrong".
    const response = (err as { response?: { status?: number; data?: unknown } })?.response;
    if (response?.status === 413) return t('errorTooLarge');
    if (!response) return t('errorNetwork');
    const data = response.data;
    // express-rate-limit answers with a plain string; our routes answer { message }.
    const reason = typeof data === 'string' ? data : (data as { message?: unknown } | undefined)?.message;
    return typeof reason === 'string' && reason.trim() && reason.length < 300 ? t('errorReason', { reason: reason.trim() }) : t('errorGeneric');
  }, [t, tc]);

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
      if (LOCKED.includes(cncErrorCode(err) ?? '')) setDemoUsed(true);
    } finally {
      if (abortRef.current === controller) setPreviewBusy(false);
    }
  }, [demo, message]);

  // Live preview: re-trace shortly after the picture or a setting changes. The free demo has ONE preview, run by a button.
  useEffect(() => {
    if (!photo || demo !== false) return undefined;
    const timer = setTimeout(() => { void runPreview(photo, settings); }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [photo, settings, demo, runPreview]);

  const onPick = async (picked: File | undefined) => {
    if (!picked) return;
    photoToken.current += 1;
    const token = photoToken.current;
    setFiles(null);
    setPreview(null);
    setError(null);
    setPreparing(true);
    // Every later upload (previews, DXF, AI portrait) re-uses this smaller copy.
    const file = await downscaleImage(picked);
    setPreparing(false);
    if (token !== photoToken.current) return;
    // A new picture starts a new crop: the previous one (and its traced copy) no longer applies.
    setCropped(null);
    setPhoto(null);
    setOriginal(null);
    setPicked(file);
    setCropState(null);
    setCropOpen(true);
  };

  // Closing the crop dialog without cropping keeps the whole picture (only the first time; later it keeps the last crop).
  const cancelCrop = () => { setCropOpen(false); if (!cropped && picked) setCropped(picked); };
  const applyCrop = (file: File, state: CropState) => { setCropOpen(false); setCropState(state); setCropped(file); };

  // The traced picture: the cropped photo, with a white background unless the user switched that off.
  useEffect(() => {
    if (!cropped) return undefined;
    photoToken.current += 1;
    const token = photoToken.current;
    let active = true;
    setFiles(null);
    setPreview(null);
    setUsingStencil(false);
    setBgNote(null);
    const use = (file: File) => { if (active && token === photoToken.current) { setOriginal(file); setPhoto(file); } };
    if (!whiteBg) { use(cropped); return () => { active = false; }; }
    setPreparing(true);
    whitenBackground(cropped)
      .then(({ file, found }) => { use(file); if (active && !found) setBgNote(t('bgNotFound')); })
      .catch(() => { use(cropped); if (active) setBgNote(t('bgFailed')); })
      .finally(() => { if (active) setPreparing(false); });
    return () => { active = false; };
  }, [cropped, whiteBg, t]);

  // Files describe the settings they were made with: a change makes them stale, so they are cleared.
  const change = (patch: Partial<CncSettings>) => { setFiles(null); setSettings((s) => ({ ...s, ...patch })); };
  const choosePreset = (preset: CncPreset) => { setFiles(null); setSettings((s) => applyPreset(s, preset)); };

  const generate = async (ai: boolean) => {
    if (!photo) return;
    if (ai && !consent) { setError(t('errorConsent')); return; }
    setBusy(ai ? 'ai' : 'dxf');
    setError(null);
    const token = photoToken.current;
    try {
      // The AI always redraws the ORIGINAL photo, never an earlier stencil.
      const result = await generateCnc(ai && original ? original : photo, settings, ai);
      if (token !== photoToken.current) return;
      if (isStencilOnly(result)) {
        // The AI drew the portrait but it is too detailed to trace here: keep the drawing for free re-tuning.
        setPhoto(stencilToFile(result.stencilPng));
        setUsingStencil(true);
        setError(result.traceError === 'TOO_COMPLEX' ? t('aiTraceTooComplex') : t('errorInvalidImage'));
        return;
      }
      setFiles(result);
      rememberCncFiles(result);
      // One archive instead of three downloads the browser may block.
      downloadZip(t, result);
      if (ai && result.stencilPng) { setPhoto(stencilToFile(result.stencilPng)); setUsingStencil(true); }
    } catch (err) {
      if (token === photoToken.current) setError(message(err));
    } finally {
      setBusy(null);
      void credits.refresh();
    }
  };

  const backToOriginal = () => { if (original) { setFiles(null); setPhoto(original); setUsingStencil(false); } };

  const previewSrc = useMemo(() => {
    if (!preview || preview.geometry) return null;
    if (preview.image) return preview.image; // the free demo's watermarked PNG
    return preview.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : null;
  }, [preview]);
  const geometry = files?.geometry ?? preview?.geometry ?? null;
  const stats = files?.stats ?? preview?.stats ?? null;
  const metered = !!credits.status?.metered || ecoTrial;

  return (
    <ToolShell>
      {!standalone && <Head><title>{t('title')}</title></Head>}
      <ToolPageHeader icon={Scissors} accent="cyan" title={t('title')} subtitle={t('subtitle')} />
      {demo === false && !standalone && <div className="mb-5"><CreditBalanceBar status={credits.status} /></div>}
      {demo && <p className="mb-5 rounded-xl border border-cyan-200 bg-cyan-50 dark:bg-cyan-950/30 dark:border-cyan-900 px-4 py-3 text-sm text-cyan-900 dark:text-cyan-200">{t('demoNote')}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
          <div>
            <p className="mb-1 text-sm font-black text-slate-900 dark:text-white">{t('photoLabel')}</p>
            <p className="mb-3 text-xs text-slate-500">{t('photoHint')}</p>
            <input ref={pickerRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { void onPick(e.target.files?.[0]); e.target.value = ''; }} data-testid="cnc-photo-input" />
            <button type="button" onClick={() => pickerRef.current?.click()} disabled={busy !== null || preparing} className={`${toolSecondaryButton} w-full`}>
              {preparing ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ImagePlus className="w-4 h-4" aria-hidden />}{preparing ? t('preparingPhoto') : photo ? t('changePhoto') : t('choosePhoto')}
            </button>
            {photo && (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => setCropOpen(true)} disabled={busy !== null || preparing || !picked} className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-700 underline-offset-2 hover:underline disabled:opacity-50 dark:text-cyan-300" data-testid="cnc-crop-open">
                  <Crop className="h-3.5 w-3.5" aria-hidden />{t('cropButton')}
                </button>
              </div>
            )}
            <label className="mt-3 flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input type="checkbox" className="mt-0.5" checked={whiteBg} onChange={(e) => setWhiteBg(e.target.checked)} disabled={preparing} data-testid="cnc-white-bg" />
              <span><span className="font-bold">{t('bgToggle')}</span><span className="block text-slate-500">{t('bgToggleHint')}</span></span>
            </label>
            {bgNote && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{bgNote}</p>}
            {photoUrl && <img src={photoUrl} alt="" className="mt-3 max-h-40 rounded-xl border border-slate-200 dark:border-slate-700 object-contain" />}
            {usingStencil && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-50 dark:bg-violet-950/30 px-3 py-2 text-xs text-violet-900 dark:text-violet-200">
                <span>{t('usingStencil')}</span>
                <button type="button" onClick={backToOriginal} className="inline-flex items-center gap-1 font-bold underline"><RotateCcw className="h-3.5 w-3.5" aria-hidden />{t('backToOriginal')}</button>
              </div>
            )}
          </div>
          <CncControls settings={settings} onChange={change} onPreset={choosePreset} artworkHeightMm={preview?.artworkHeightMm ?? null} disabled={busy !== null} />
        </section>

        <section className="space-y-4">
          {geometry && stats ? (
            <div className="relative">
              {previewBusy && <PreviewSpinner label={t('previewBusy')} />}
              <PreFlightPanel geometry={geometry} stats={stats} preset={settings.preset} />
            </div>
          ) : (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-black text-slate-900 dark:text-white">{t('previewTitle')}</h2>
              </div>
              <div className="relative flex min-h-[260px] items-center justify-center rounded-2xl bg-slate-50 dark:bg-slate-950 p-2">
                {(previewBusy || preparing) && <PreviewSpinner label={preparing ? t('preparingPhoto') : t('previewBusy')} />}
                {previewSrc ? (
                  <ZoomPanViewport className="w-full"><img src={previewSrc} alt={t('previewTitle')} className="max-h-[520px] w-full object-contain" data-testid="cnc-preview" draggable={false} /></ZoomPanViewport>
                ) : (
                  <div className="w-full px-2 py-4 text-center">
                    <p className="px-6 text-sm text-slate-500">{t('previewEmpty')}</p>
                    {/* Before the first photo the empty preview shows the admin's how-to video; a photo replaces it. */}
                    {!photo && tutorialVideo && (
                      <div className="mx-auto mt-4 max-w-xl text-left" data-testid="cnc-empty-video">
                        <p className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white"><PlayCircle className="h-4 w-4 text-cyan-600" aria-hidden />{t('videoTitle')}</p>
                        <VideoEmbed url={tutorialVideo} title={t('videoTitle')} />
                      </div>
                    )}
                  </div>
                )}
              </div>
              {preview?.watermarked && <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">{t('previewWatermark')}</p>}
              {demo && photo && (
                <button type="button" className={`${toolPrimaryButton} mt-4`} disabled={previewBusy || demoUsed} onClick={() => photo && runPreview(photo, settings)}>
                  {previewBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}{t('runPreview')}
                </button>
              )}
            </div>
          )}

          {demo === false && (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
              <div className="space-y-2">
                <button type="button" className={toolPrimaryButton} disabled={!photo || busy !== null} onClick={() => generate(false)} data-testid="cnc-generate">
                  {busy === 'dxf' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <FileCheck2 className="w-4 h-4" aria-hidden />}
                  {busy === 'dxf' ? t('generating') : <>{t('generateDxf')}<CreditCost action="cnc-dxf.vector" metered={metered} /></>}
                </button>
                <ActionCostNote action="cnc-dxf.vector" status={credits.status} className="block" />
              </div>
              <div className="rounded-2xl border border-violet-200 dark:border-violet-900 p-4 space-y-3">
                <p className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-violet-600" aria-hidden />{t('aiModeTitle')}</p>
                <p className="text-xs text-slate-500">{t('aiHint')}</p>
                <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  <span>{t('aiConsent')}</span>
                </label>
                <ActionCostNote action="cnc-dxf.ai-portrait" status={credits.status} className="block" />
                <button type="button" className={toolSecondaryButton} disabled={!photo || busy !== null || !consent} onClick={() => generate(true)} data-testid="cnc-generate-ai">
                  {busy === 'ai' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
                  {busy === 'ai' ? t('generatingAi') : <>{t('generateAi')}<CreditCost action="cnc-dxf.ai-portrait" metered={metered} /></>}
                </button>
              </div>
            </div>
          )}

          {busy && <GenerateProgress ai={busy === 'ai'} />}

          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

          {files && <CncReadyFiles files={files} />}
        </section>
      </div>
      {cropOpen && picked && <PhotoCropper file={picked} initial={cropState} onCancel={cancelCrop} onApply={applyCrop} />}
      <CncHistory className="mt-6" />
      <ToolUsageRules toolKey="cnc-dxf" className="mt-8" />
    </ToolShell>
  );
}

/** Centered "building contours" spinner over the preview while the server traces. */
function PreviewSpinner({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/50 dark:bg-slate-950/50" role="status" aria-live="polite" data-testid="cnc-preview-spinner">
      <span className="inline-flex items-center gap-2 rounded-full bg-white/95 dark:bg-slate-900/95 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 shadow-lg">
        <Loader2 className="h-5 w-5 animate-spin text-cyan-600" aria-hidden />{label}
      </span>
    </div>
  );
}
