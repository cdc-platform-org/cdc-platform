/**
 * CNC studio, tab "Portrait & logo" (inside CncDxfStudio.tsx, which owns the page frame, credits and tabs).
 * Two clearly separate modes, because tracing the raw shadows of a real photo often distorts a face:
 *  portrait  (recommended for photos of people) the AI redraws the photo as stencil art first (AI price), with an
 *            automatic white background in the browser (utils/removeBackground.ts); a plain trace stays available;
 *  logo      a ready black-and-white logo / graphic is vectorised directly (1 credit); no background removal.
 * Both give CAM-ready vectors on the CUT (red) and ENGRAVE (blue) layers for the four materials, outer cut offset,
 * mirror, dust filter and node optimisation; live server-traced preview (PreFlightPanel: CAM lines or the realistic
 * mockup) and DXF R2000 + R12 + SVG + JPG in one .zip (CncReadyFiles.tsx).
 * Access, the free demo (one watermarked preview) and credits are enforced by Backend routes/cncDxf.ts.
 * Big photos are shrunk to 2048 px before any upload (utils/downscaleImage.ts), then cropped / turned (PhotoCropper.tsx).
 * Copy: public/locales/<lang>/cncDxf.json.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { BadgeCheck, Crop, FileCheck2, ImagePlus, Loader2, PenTool, PlayCircle, RotateCcw, Sparkles, UserRound } from 'lucide-react';
import { toolPrimaryButton, toolSecondaryButton } from '../ToolShell';
import CncControls from './CncControls';
import PreFlightPanel from './PreFlightPanel';
import ZoomPanViewport from './ZoomPanViewport';
import GenerateProgress from './GenerateProgress';
import PreviewSpinner from './PreviewSpinner';
import { rememberCncFiles } from './CncHistory';
import CreditCost from '../../aiCredits/CreditCost';
import ActionCostNote from '../../aiCredits/ActionCostNote';
import { LOCKED_CODES, PREVIEW_DELAY_MS, isCanceled, useCncErrorMessage, type useCncAccess } from './useCncStudio';
import {
  DEFAULT_CNC_SETTINGS, applyPreset, cncErrorCode, generateCnc, logoStyle, portraitStyle, previewCnc, stencilToFile,
  isStencilOnly, type CncFiles, type CncPreset, type CncPreview, type CncSettings,
} from '../../../services/cncDxfService';
import { downscaleImage } from '../../../utils/downscaleImage';
import { whitenBackground } from '../../../utils/removeBackground';
import PhotoCropper, { type CropState } from './PhotoCropper';
import CncReadyFiles, { downloadZip } from './CncReadyFiles';
import VideoEmbed from '../../shared/VideoEmbed';
import { useToolTutorialVideo } from '../useToolTutorialVideo';

type Mode = 'portrait' | 'logo';

export default function CncPortraitStudio({ access }: { access: ReturnType<typeof useCncAccess> }) {
  const { t } = useTranslation('cncDxf');
  const tutorialVideo = useToolTutorialVideo('cnc-dxf');
  const message = useCncErrorMessage();
  const { credits, demo, metered } = access;
  const [mode, setMode] = useState<Mode>('portrait');
  const [original, setOriginal] = useState<File | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [usingStencil, setUsingStencil] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  // Portrait is the default tab: wood starts as one silhouette CUT + engraved face, not a through-cut stencil (cncDxfService.portraitStyle).
  const [settings, setSettings] = useState<CncSettings>(() => portraitStyle(DEFAULT_CNC_SETTINGS));
  const [preview, setPreview] = useState<CncPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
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
    if (!photo) { setPhotoUrl(null); return undefined; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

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
      if (isCanceled(err, controller.signal)) return;
      setError(message(err));
      if (LOCKED_CODES.includes(cncErrorCode(err) ?? '')) setDemoUsed(true);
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
    // A logo is already black on white; the person-segmentation model would only damage it.
    if (!whiteBg || mode === 'logo') { use(cropped); return () => { active = false; }; }
    setPreparing(true);
    whitenBackground(cropped)
      .then(({ file, found }) => { use(file); if (active && !found) setBgNote(t('bgNotFound')); })
      .catch(() => { use(cropped); if (active) setBgNote(t('bgFailed')); })
      .finally(() => { if (active) setPreparing(false); });
    return () => { active = false; };
  }, [cropped, whiteBg, mode, t]);

  // Files describe the settings they were made with: a change makes them stale, so they are cleared.
  const change = (patch: Partial<CncSettings>) => { setFiles(null); setSettings((s) => ({ ...s, ...patch })); };
  const styleFor = (id: Mode, s: CncSettings) => (id === 'portrait' ? portraitStyle(s) : logoStyle(s));
  const choosePreset = (preset: CncPreset) => { setFiles(null); setSettings((s) => styleFor(mode, applyPreset(s, preset))); };
  // Portrait and logo start from different wood behaviour (engraved face vs a through-cut part), so switching resets to that style.
  const chooseMode = (id: Mode) => { if (id === mode) return; setMode(id); setFiles(null); setSettings((s) => styleFor(id, applyPreset(s, s.preset))); };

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
  const modes: Array<{ id: Mode; icon: typeof UserRound; title: string; hint: string; badge?: string }> = [
    { id: 'portrait', icon: UserRound, title: t('modePortrait'), hint: t('modePortraitHint'), badge: t('modeRecommended') },
    { id: 'logo', icon: PenTool, title: t('modeLogo'), hint: t('modeLogoHint') },
  ];

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('modeLabel')}>
            {modes.map(({ id, icon: Icon, title, hint, badge }) => (
              <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => chooseMode(id)} data-testid={`cnc-mode-${id}`}
                className={`rounded-xl border-2 p-3 text-left transition ${mode === id ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/30' : 'border-slate-200 dark:border-slate-700 hover:border-cyan-300'}`}>
                <span className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white"><Icon className="h-4 w-4 text-cyan-600" aria-hidden />{title}</span>
                {badge && <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"><BadgeCheck className="h-3 w-3" aria-hidden />{badge}</span>}
                <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{hint}</span>
              </button>
            ))}
          </div>
          <div>
            <p className="mb-1 text-sm font-black text-slate-900 dark:text-white">{t(mode === 'logo' ? 'logoLabel' : 'photoLabel')}</p>
            <p className="mb-3 text-xs text-slate-500">{t(mode === 'logo' ? 'logoHint' : 'photoHint')}</p>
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
            {mode === 'portrait' && (
              <label className="mt-3 flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input type="checkbox" className="mt-0.5" checked={whiteBg} onChange={(e) => setWhiteBg(e.target.checked)} disabled={preparing} data-testid="cnc-white-bg" />
                <span><span className="font-bold">{t('bgToggle')}</span><span className="block text-slate-500">{t('bgToggleHint')}</span></span>
              </label>
            )}
            {bgNote && mode === 'portrait' && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{bgNote}</p>}
            {photoUrl && <img src={photoUrl} alt="" className="mt-3 max-h-40 rounded-xl border border-slate-200 dark:border-slate-700 object-contain" />}
            {usingStencil && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-50 dark:bg-violet-950/30 px-3 py-2 text-xs text-violet-900 dark:text-violet-200">
                <span>{t('usingStencil')}</span>
                <button type="button" onClick={backToOriginal} className="inline-flex items-center gap-1 font-bold underline"><RotateCcw className="h-3.5 w-3.5" aria-hidden />{t('backToOriginal')}</button>
              </div>
            )}
          </div>
          <CncControls settings={settings} onChange={change} onPreset={choosePreset} artworkHeightMm={preview?.artworkHeightMm ?? null} disabled={busy !== null} stencilToggle={mode === 'portrait'} />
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
              {mode === 'portrait' && (
                <div className="rounded-2xl border-2 border-violet-300 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/20 p-4 space-y-3" data-testid="cnc-ai-block">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-violet-600" aria-hidden />{t('aiModeTitle')}
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">{t('modeRecommended')}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{t('aiHint')}</p>
                  <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                    <span>{t('aiConsent')}</span>
                  </label>
                  <ActionCostNote action="cnc-dxf.ai-portrait" status={credits.status} className="block" />
                  <button type="button" className={toolPrimaryButton} disabled={!photo || busy !== null || !consent} onClick={() => generate(true)} data-testid="cnc-generate-ai">
                    {busy === 'ai' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
                    {busy === 'ai' ? t('generatingAi') : <>{t('generateAi')}<CreditCost action="cnc-dxf.ai-portrait" metered={metered} /></>}
                  </button>
                </div>
              )}
              <div className="space-y-2">
                {mode === 'portrait' && <p className="text-xs text-slate-500">{t('plainTraceHint')}</p>}
                <button type="button" className={mode === 'logo' ? toolPrimaryButton : toolSecondaryButton} disabled={!photo || busy !== null} onClick={() => generate(false)} data-testid="cnc-generate">
                  {busy === 'dxf' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <FileCheck2 className="w-4 h-4" aria-hidden />}
                  {busy === 'dxf' ? t('generating') : <>{t(mode === 'logo' ? 'generateDxf' : 'generatePlain')}<CreditCost action="cnc-dxf.vector" metered={metered} /></>}
                </button>
                <ActionCostNote action="cnc-dxf.vector" status={credits.status} className="block" />
              </div>
            </div>
          )}

          {busy && <GenerateProgress ai={busy === 'ai'} />}

          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

          {files && <CncReadyFiles files={files} />}
        </section>
      </div>
      {cropOpen && picked && <PhotoCropper file={picked} initial={cropState} onCancel={cancelCrop} onApply={applyCrop} />}
    </>
  );
}
