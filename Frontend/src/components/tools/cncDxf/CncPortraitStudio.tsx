/**
 * CNC studio, tab "Photo portrait" (inside CncDxfStudio.tsx, which owns the page frame, credits and tabs).
 * One flow, because tracing the raw shadows of a real photo distorts a face: the AI redraws the photo as stencil art
 * (AI price), with an automatic white background in the browser (utils/removeBackground.ts). The live preview of the
 * raw photo before that is only a free look at size and material; there is no direct-trace download of a photo.
 * After the AI stencil:
 *  - the stencil can be touched up with a brush / eraser (StencilEditor.tsx, in the browser): fill a gap under the
 *    neck, wipe a speck; settings and touch-ups re-trace as free previews, a new file from the stencil is 1 credit;
 *  - the generated file can be cleaned right on the Pre-Flight preview (useContourEditor.ts + ContourEditor.tsx):
 *    select stray contours, delete, undo / redo / reset; the stats and every download follow (services/cncEditedFiles.ts),
 *    free of charge. Those edits belong to that file set and end when a new one is made.
 * Vectors on the CUT (red) and ENGRAVE (blue) layers for the four materials, outer cut offset, mirror, dust filter
 * and node optimisation; DXF R2000 + R12 + SVG + JPG in one .zip (CncReadyFiles.tsx).
 * Access, the free demo (one watermarked preview) and credits are enforced by Backend routes/cncDxf.ts.
 * Big photos are shrunk to 2048 px before any upload (utils/downscaleImage.ts), then cropped / turned (PhotoCropper.tsx).
 * Copy: public/locales/<lang>/cncDxf.json.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Crop, FileCheck2, ImagePlus, Loader2, Paintbrush, PlayCircle, RotateCcw, Sparkles, UserRound } from 'lucide-react';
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
  DEFAULT_CNC_SETTINGS, applyPreset, cncErrorCode, generateCnc, portraitStyle, previewCnc, stencilToFile,
  isStencilOnly, type CncFiles, type CncPreset, type CncPreview, type CncSettings,
} from '../../../services/cncDxfService';
import { buildEditedFiles } from '../../../services/cncEditedFiles';
import { downscaleImage } from '../../../utils/downscaleImage';
import { whitenBackground } from '../../../utils/removeBackground';
import { sameStrokes, type Stroke } from '../../../utils/strokeHistory';
import PhotoCropper, { type CropState } from './PhotoCropper';
import StencilEditor from './StencilEditor';
import { useContourEditor } from './useContourEditor';
import CncReadyFiles, { downloadZip } from './CncReadyFiles';
import VideoEmbed from '../../shared/VideoEmbed';
import { useToolTutorialVideo } from '../useToolTutorialVideo';

const NO_STROKES: readonly Stroke[] = [];

export default function CncPortraitStudio({ access }: { access: ReturnType<typeof useCncAccess> }) {
  const { t } = useTranslation('cncDxf');
  const tutorialVideo = useToolTutorialVideo('cnc-dxf');
  const message = useCncErrorMessage();
  const { credits, demo, metered } = access;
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
  // The stencil exactly as the AI drew it, and the brush / eraser strokes the user painted over it (StencilEditor).
  const [aiStencil, setAiStencil] = useState<File | null>(null);
  const [stencilStrokes, setStencilStrokes] = useState<readonly Stroke[]>(NO_STROKES);
  const [stencilOpen, setStencilOpen] = useState(false);
  const editor = useContourEditor(files);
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
    // A new crop is a new picture: an AI stencil of the old one (and its touch-ups) no longer belongs to it.
    setAiStencil(null);
    setStencilStrokes(NO_STROKES);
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
  const choosePreset = (preset: CncPreset) => { setFiles(null); setSettings((s) => portraitStyle(applyPreset(s, preset))); };

  /** A fresh AI drawing replaces the picture; earlier touch-ups were made on another drawing, so they start over. */
  const takeAiStencil = (stencil: File) => {
    setAiStencil(stencil);
    setStencilStrokes(NO_STROKES);
    setPhoto(stencil);
    setUsingStencil(true);
  };

  const closeStencil = useCallback(() => setStencilOpen(false), []);
  const applyStencil = useCallback((file: File, strokes: readonly Stroke[]) => {
    setStencilOpen(false);
    // Applied without a change: the files made from this stencil still match it.
    if (sameStrokes(strokes, stencilStrokes)) return;
    setStencilStrokes(strokes);
    setFiles(null);
    setError(null);
    setPhoto(file);
    setUsingStencil(true);
  }, [stencilStrokes]);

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
        takeAiStencil(stencilToFile(result.stencilPng));
        setError(result.traceError === 'TOO_COMPLEX' ? t('aiTraceTooComplex') : t('errorInvalidImage'));
        return;
      }
      setFiles(result);
      rememberCncFiles(result);
      // One archive instead of three downloads the browser may block.
      downloadZip(t, result);
      if (ai && result.stencilPng) takeAiStencil(stencilToFile(result.stencilPng));
    } catch (err) {
      if (token === photoToken.current) setError(message(err));
    } finally {
      setBusy(null);
      void credits.refresh();
    }
  };


  const backToOriginal = () => { if (original) { setFiles(null); setPhoto(original); setUsingStencil(false); } };

  // The cleaned-up file set, written once per edit step and kept in "Your files"; the first download stays as it was.
  const exportCache = useRef<{ files: CncFiles; deleted: ReadonlySet<string>; done: Promise<CncFiles> } | null>(null);
  const { model: contourModel, deleted: deletedContours } = editor;
  const exportFiles = useCallback((): Promise<CncFiles> => {
    if (!files || !contourModel) return Promise.reject(new Error('no files'));
    const cached = exportCache.current;
    if (cached && cached.files === files && cached.deleted === deletedContours) return cached.done;
    const done = buildEditedFiles(files, contourModel, deletedContours)
      .then((edited) => { rememberCncFiles(edited); return edited; })
      .catch((err: unknown) => { exportCache.current = null; setError(t('errorGeneric')); throw err; });
    exportCache.current = { files, deleted: deletedContours, done };
    return done;
  }, [files, contourModel, deletedContours, t]);

  const previewSrc = useMemo(() => {
    if (!preview || preview.geometry) return null;
    if (preview.image) return preview.image; // the free demo's watermarked PNG
    return preview.svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.svg)}` : null;
  }, [preview]);
  // A generated file set is shown as edited in the Pre-Flight editor; a live preview as it came.
  const geometry = files ? editor.geometry ?? files.geometry : preview?.geometry ?? null;
  const stats = files ? editor.stats ?? files.stats : preview?.stats ?? null;
  const editedFrame = files && editor.removedCount > 0 && editor.extents ? editor.extents : null;

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_1fr]">
        <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
          <div className="rounded-xl border-2 border-cyan-500 bg-cyan-50 p-3 dark:bg-cyan-950/30" data-testid="cnc-portrait-flow">
            <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white"><UserRound className="h-4 w-4 text-cyan-600" aria-hidden />{t('flowTitle')}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{t('flowHint')}</p>
          </div>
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
              <div className="mt-2 space-y-2 rounded-xl bg-violet-50 dark:bg-violet-950/30 px-3 py-2 text-xs text-violet-900 dark:text-violet-200">
                <p>{t('usingStencil')}{stencilStrokes.length > 0 && <span className="ml-1 font-bold" data-testid="cnc-stencil-edited">{t('stencilEdited')}</span>}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {aiStencil && (
                    <button type="button" onClick={() => setStencilOpen(true)} disabled={busy !== null} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 py-1.5 font-bold text-white hover:bg-violet-500 disabled:opacity-50" data-testid="cnc-stencil-edit">
                      <Paintbrush className="h-3.5 w-3.5" aria-hidden />{t('stencilEdit')}
                    </button>
                  )}
                  <button type="button" onClick={backToOriginal} className="inline-flex items-center gap-1 font-bold underline"><RotateCcw className="h-3.5 w-3.5" aria-hidden />{t('backToOriginal')}</button>
                </div>
              </div>
            )}
          </div>
          <CncControls settings={settings} onChange={change} onPreset={choosePreset} artworkHeightMm={preview?.artworkHeightMm ?? null} disabled={busy !== null} stencilToggle />
        </section>

        <section className="space-y-4">
          {geometry && stats ? (
            <div className="relative">
              {previewBusy && !files && <PreviewSpinner label={t('previewBusy')} />}
              <PreFlightPanel geometry={geometry} stats={stats} preset={settings.preset} editor={files ? editor : null} sizeMm={editedFrame} />
              {!files && usingStencil && <p className="mt-2 px-1 text-xs text-slate-500" data-testid="cnc-edit-after-generate">{t('editAfterGenerate')}</p>}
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
              <div className="rounded-2xl border-2 border-violet-300 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/20 p-4 space-y-3" data-testid="cnc-ai-block">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-violet-600" aria-hidden />{t('aiModeTitle')}</p>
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
              {/* Only the AI stencil is traced into a file: after a touch-up or a new setting, without a new AI drawing. */}
              {usingStencil && !files && (
                <div className="space-y-2" data-testid="cnc-stencil-dxf">
                  <p className="text-xs text-slate-500">{t('stencilDxfHint')}</p>
                  <button type="button" className={toolSecondaryButton} disabled={!photo || busy !== null} onClick={() => generate(false)} data-testid="cnc-generate">
                    {busy === 'dxf' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <FileCheck2 className="w-4 h-4" aria-hidden />}
                    {busy === 'dxf' ? t('generating') : <>{t('generateFromStencil')}<CreditCost action="cnc-dxf.vector" metered={metered} /></>}
                  </button>
                  <ActionCostNote action="cnc-dxf.vector" status={credits.status} className="block" />
                </div>
              )}
            </div>
          )}

          {busy && <GenerateProgress ai={busy === 'ai'} />}

          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</div>}

          {files && (
            <CncReadyFiles files={editedFrame ? { ...files, widthMm: editedFrame.widthMm, heightMm: editedFrame.heightMm } : files} resolve={editor.removedCount > 0 ? exportFiles : undefined}
              editedCount={editor.removedCount} blocked={editor.empty} />
          )}
        </section>
      </div>
      {cropOpen && picked && <PhotoCropper file={picked} initial={cropState} onCancel={cancelCrop} onApply={applyCrop} />}
      {stencilOpen && aiStencil && <StencilEditor base={aiStencil} strokes={stencilStrokes} onCancel={closeStencil} onApply={applyStencil} />}
    </>
  );
}
