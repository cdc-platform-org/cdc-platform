// Shared state of the three CNC studio tabs (CncDxfStudio.tsx): who is looking (free demo / ecosystem trial / pass,
// from aiToolSubscriptionService), whether prices are shown, one place that turns an API error into a sentence, and
// useDesignRunner - the live preview + "Generate DXF" loop of the text and drawing tabs.
// Copy: public/locales/<lang>/cncDxf.json (error*), aiCredits.json (exhausted).
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { useAiCredits } from '../../aiCredits/useAiCredits';
import { MONTHLY_CREDITS } from '../../aiCredits/aiCreditCosts';
import { isCreditsExhausted } from '../../../services/aiCreditsService';
import { getAiToolSubscriptionState } from '../../../services/aiToolSubscriptionService';
import { cncErrorCode, type CncFiles, type CncPreview, type CncSettings } from '../../../services/cncDxfService';
import { generateCncDesign, previewCncDesign, type CncDrawDesign, type CncTextDesign } from '../../../services/cncDesignService';
import { rememberCncFiles } from './CncHistory';
import { downloadZip } from './CncReadyFiles';

export const LOCKED_CODES = ['TOOL_LOCKED', 'TRIAL_LIMIT_REACHED', 'TRIAL_EXPIRED'];
export const PREVIEW_DELAY_MS = 450;

export function useCncAccess() {
  const credits = useAiCredits();
  // null until the access state is known: no automatic preview may spend the free demo's one preview before that.
  const [demo, setDemo] = useState<boolean | null>(null);
  // The ecosystem auto-trial pays with wallet credits even without a paid pass, so its prices are shown too.
  const [ecoTrial, setEcoTrial] = useState(false);
  useEffect(() => {
    let active = true;
    getAiToolSubscriptionState('cnc-dxf')
      .then((s) => { if (active) { setDemo(s.source === 'TRIAL'); setEcoTrial(s.source === 'ECOSYSTEM' && s.ecosystem?.status === 'trial'); } })
      .catch(() => { if (active) setDemo(true); });
    return () => { active = false; };
  }, []);
  return { credits, demo, ecoTrial, metered: !!credits.status?.metered || ecoTrial };
}

export function useCncErrorMessage() {
  const { t } = useTranslation('cncDxf');
  const { t: tc } = useTranslation('aiCredits');
  return useCallback((err: unknown): string => {
    if (isCreditsExhausted(err)) return tc('exhausted', { limit: MONTHLY_CREDITS });
    switch (cncErrorCode(err)) {
      case 'INVALID_IMAGE': return t('errorInvalidImage');
      case 'TOO_COMPLEX': return t('errorTooComplex');
      case 'AI_UNAVAILABLE': return t('errorAiUnavailable');
      case 'CONSENT_REQUIRED': return t('errorConsent');
      case 'TRIAL_NO_DOWNLOAD': return t('errorNoDownload');
      case 'EMPTY_DESIGN': return t('errorEmptyDesign');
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
}

/** True for an aborted request (a newer preview replaced it): not an error to show. */
export const isCanceled = (err: unknown, signal: AbortSignal) => signal.aborted || (err as { code?: string })?.code === 'ERR_CANCELED';

type Access = ReturnType<typeof useCncAccess>;

/**
 * Live preview (re-traced shortly after the design or a setting changes; the free demo gets ONE, by button) and the
 * paid "Generate DXF" (files + automatic .zip) for the text or drawing tab. `ready` = there is something to send.
 */
export function useDesignRunner<K extends 'text' | 'draw'>(kind: K, design: K extends 'text' ? CncTextDesign : CncDrawDesign, settings: CncSettings, ready: boolean, access: Access) {
  const { t } = useTranslation('cncDxf');
  const message = useCncErrorMessage();
  const [preview, setPreview] = useState<CncPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [files, setFiles] = useState<CncFiles | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoUsed, setDemoUsed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  // Bumped on every change: files that arrive for an older design are ignored.
  const version = useRef(0);
  const { demo } = access;

  const runPreview = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPreviewBusy(true);
    setError(null);
    try {
      setPreview(await previewCncDesign(kind, design, settings, controller.signal));
      if (demo) setDemoUsed(true);
    } catch (err) {
      if (isCanceled(err, controller.signal)) return;
      setError(message(err));
      if (LOCKED_CODES.includes(cncErrorCode(err) ?? '')) setDemoUsed(true);
    } finally {
      if (abortRef.current === controller) setPreviewBusy(false);
    }
  }, [kind, design, settings, demo, message]);

  // Files describe the design they were made from: any change makes them stale (switching tabs does not).
  useEffect(() => { version.current += 1; setFiles(null); }, [design, settings]);
  useEffect(() => {
    if (!ready || demo !== false) return undefined;
    const timer = setTimeout(() => { void runPreview(); }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ready, demo, runPreview]);

  const generate = useCallback(async () => {
    if (!ready) return;
    const mine = version.current;
    setBusy(true);
    setError(null);
    try {
      const result = await generateCncDesign(kind, design, settings);
      // Paid for, so never thrown away: saved and downloaded even if the design was edited meanwhile; only the
      // "ready" card is skipped then, because it would no longer match what is on screen.
      rememberCncFiles(result);
      downloadZip(t, result);
      if (mine === version.current) setFiles(result);
    } catch (err) {
      if (mine === version.current) setError(message(err));
    } finally {
      setBusy(false);
      void access.credits.refresh();
    }
  }, [ready, kind, design, settings, t, message, access.credits]);

  return { preview, previewBusy, files, busy, error, setError, demoUsed, runPreview, generate };
}
