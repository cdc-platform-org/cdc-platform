// CNC studio, drawing tab, "AI sketch": the user describes a picture (Georgian or English, e.g. "a minimal mountain
// and sun in a circle"), the AI draws a clean black-and-white stencil (Backend /cnc-dxf/sketch-ai, the AI price) and
// it is traced into DXF at once. Like the AI portrait, the stencil stays here: later setting changes re-trace it with
// free previews (/cnc-dxf/preview) and new files cost the standard 1 credit (/cnc-dxf/generate).
// Copy: public/locales/<lang>/cncDxf.json (sketch*).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2, Sparkles } from 'lucide-react';
import { toolSecondaryButton } from '../ToolShell';
import CncControls from './CncControls';
import CncDesignOutput from './CncDesignOutput';
import GenerateProgress from './GenerateProgress';
import CreditCost from '../../aiCredits/CreditCost';
import ActionCostNote from '../../aiCredits/ActionCostNote';
import { rememberCncFiles } from './CncHistory';
import { downloadZip } from './CncReadyFiles';
import { PREVIEW_DELAY_MS, isCanceled, useCncErrorMessage, type useCncAccess } from './useCncStudio';
import { DEFAULT_CNC_SETTINGS, applyPreset, generateCnc, isStencilOnly, previewCnc, stencilToFile, type CncFiles, type CncPreview, type CncSettings } from '../../../services/cncDxfService';
import { sketchCnc } from '../../../services/cncDesignService';

export default function CncSketchPanel({ access }: { access: ReturnType<typeof useCncAccess> }) {
  const { t } = useTranslation('cncDxf');
  const message = useCncErrorMessage();
  const [prompt, setPrompt] = useState('');
  const [consent, setConsent] = useState(false);
  const [settings, setSettings] = useState<CncSettings>({ ...DEFAULT_CNC_SETTINGS, widthMm: 120 });
  const [stencil, setStencil] = useState<File | null>(null);
  const [stencilUrl, setStencilUrl] = useState<string | null>(null);
  const [preview, setPreview] = useState<CncPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [files, setFiles] = useState<CncFiles | null>(null);
  const [busy, setBusy] = useState<'ai' | 'dxf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // A preview right after the AI answer would only repeat it: the first settings change starts them.
  const skipNext = useRef(false);

  useEffect(() => {
    if (!stencil) { setStencilUrl(null); return undefined; }
    const url = URL.createObjectURL(stencil);
    setStencilUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [stencil]);

  const runPreview = useCallback(async (file: File, current: CncSettings) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPreviewBusy(true);
    setError(null);
    try {
      setPreview(await previewCnc(file, current, controller.signal));
    } catch (err) {
      if (!isCanceled(err, controller.signal)) setError(message(err));
    } finally {
      if (abortRef.current === controller) setPreviewBusy(false);
    }
  }, [message]);

  useEffect(() => {
    if (!stencil || access.demo !== false) return undefined;
    if (skipNext.current) { skipNext.current = false; return undefined; }
    setFiles(null);
    const timer = setTimeout(() => { void runPreview(stencil, settings); }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [stencil, settings, access.demo, runPreview]);

  const draw = async () => {
    if (!consent || prompt.trim().length < 3) return;
    setBusy('ai');
    setError(null);
    try {
      const result = await sketchCnc(prompt.trim(), settings);
      skipNext.current = true;
      if (result.stencilPng) setStencil(stencilToFile(result.stencilPng));
      if (isStencilOnly(result)) { setError(result.traceError === 'TOO_COMPLEX' ? t('aiTraceTooComplex') : t('errorInvalidImage')); return; }
      setFiles(result);
      setPreview(null);
      rememberCncFiles(result);
      downloadZip(t, result);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
      void access.credits.refresh();
    }
  };

  const retrace = async () => {
    if (!stencil) return;
    setBusy('dxf');
    setError(null);
    try {
      const result = await generateCnc(stencil, settings, false);
      if (isStencilOnly(result)) return;
      setFiles(result);
      rememberCncFiles(result);
      downloadZip(t, result);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
      void access.credits.refresh();
    }
  };

  const examples = useMemo(() => [t('sketchExample1'), t('sketchExample2'), t('sketchExample3')], [t]);

  if (access.demo) return <p className="rounded-xl border border-cyan-200 bg-cyan-50 dark:bg-cyan-950/30 dark:border-cyan-900 px-4 py-3 text-sm text-cyan-900 dark:text-cyan-200">{t('sketchDemoNote')}</p>;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr]">
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-5">
        <div className="space-y-3 rounded-2xl border border-violet-200 dark:border-violet-900 p-4">
          <label htmlFor="cnc-sketch-prompt" className="flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white"><Sparkles className="h-4 w-4 text-violet-600" aria-hidden />{t('sketchTitle')}</label>
          <textarea id="cnc-sketch-prompt" rows={3} maxLength={300} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t('sketchPlaceholder')} data-testid="cnc-sketch-prompt"
            className="w-full resize-y rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
          <div className="flex flex-wrap gap-1.5">
            {examples.map((ex) => <button key={ex} type="button" onClick={() => setPrompt(ex)} className="rounded-full bg-violet-50 dark:bg-violet-950/30 px-2.5 py-1 text-[11px] font-semibold text-violet-800 dark:text-violet-200">{ex}</button>)}
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="cnc-sketch-consent" />
            <span>{t('sketchConsent')}</span>
          </label>
          <ActionCostNote action="cnc-dxf.ai-sketch" status={access.credits.status} className="block" />
          <button type="button" className={toolSecondaryButton} disabled={!consent || prompt.trim().length < 3 || busy !== null} onClick={() => void draw()} data-testid="cnc-sketch-generate">
            {busy === 'ai' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />}
            {busy === 'ai' ? t('generatingAi') : <>{t('sketchGenerate')}<CreditCost action="cnc-dxf.ai-sketch" metered={access.metered} /></>}
          </button>
          {busy === 'ai' && <GenerateProgress ai />}
        </div>
        {stencilUrl && <img src={stencilUrl} alt={t('sketchStencilAlt')} className="max-h-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white object-contain" data-testid="cnc-sketch-stencil" />}
        <CncControls settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} onPreset={(preset) => setSettings((s) => applyPreset(s, preset))} artworkHeightMm={preview?.artworkHeightMm ?? files?.artworkHeightMm ?? null} disabled={busy !== null} />
      </section>

      <CncDesignOutput
        preview={preview} files={files} preset={settings.preset} previewBusy={previewBusy}
        demo={access.demo} demoUsed={false} canPreview={!!stencil} onDemoPreview={() => undefined}
        busy={busy === 'dxf'} onGenerate={() => void retrace()} metered={access.metered} creditStatus={access.credits.status}
        error={error} empty={t('sketchEmpty')}
      />
    </div>
  );
}
