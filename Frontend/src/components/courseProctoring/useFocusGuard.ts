/**
 * Focus Guard hook - loads the guard's state from the server and, once the learner accepted the rules, reports what the
 * browser can see: leaving the page (visibilitychange / blur), screenshot keys, copy / cut / paste, right click.
 * Exports: useFocusGuard, GuardBanner, GuardStatus, GuardTransport, GUARD_REFRESH_EVENT.
 * A `transport` replaces the catalog endpoints (/api/course-proctoring): the group final exam of a mentor course keeps its
 * own per-attempt log (Backend finalExamService.ts, client src/services/courseMentorDrillService.ts) with the same view shape.
 *
 * The server is the source of truth for warnings, the limit and the pause; this hook only sends reports and shows what
 * comes back. Reports are best effort (a failed request is ignored), and nothing here calls an AI model or the camera.
 *  - Responses are applied in request order (a slow older answer never overwrites a newer one).
 *  - A pause is counted down from the server's `remainingMs`, never from comparing the PC clock with a server timestamp,
 *    and while paused the hook keeps asking the server until it says the lesson is open again.
 *  - Leaving the page for a file picker, or because the page itself is closing / reloading, is not a violation.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ProctoringContext,
  ProctoringEventType,
  ProctoringView,
  getProctoringPolicy,
  reportProctoringEvent,
} from '../../services/courseProctoringService';
import { FocusEpisode, REPEAT_GAP_MS, isScreenshotShortcut } from './focusGuardCore';

export type GuardStatus = 'idle' | 'loading' | 'error' | 'ready';
export type BannerKind = 'focus' | 'screenshot' | 'clipboard';
export interface GuardBanner {
  kind: BannerKind;
  count: number;
  max: number;
  /** This report reached the limit. */
  limit: boolean;
}

/** Where the guard reads its state and sends reports; the default is the catalog proctoring API. Keep it stable (useMemo). */
export interface GuardTransport {
  load: () => Promise<ProctoringView>;
  report: (eventType: ProctoringEventType) => Promise<ProctoringView>;
}

/** Dispatched on window by the lesson UI when an AI endpoint answers 423 PROCTORING_PAUSED, so the guard asks the server again. */
export const GUARD_REFRESH_EVENT = 'cdc:focus-guard-refresh';

interface Options {
  /** Catalog course id or the mentor course id of an AI lesson. */
  courseId: string | null;
  /** The open lesson (LESSON context); null while none is open, or for the exam. */
  lessonId: string | null;
  context: ProctoringContext;
  /** The guard applies to what is on screen now (fetches the state, shows the rules). */
  enforce: boolean;
  /** Listen for violations (a lesson is open / the exam is running). */
  listening: boolean;
  transport?: GuardTransport;
}

const BLUR_DEBOUNCE_MS = 250; // a modal confirm() freezes timers, so its blur never reports
const FILE_DIALOG_GRACE_MS = 60_000;
const BANNER_MS = 7000;
const POLL_FAR_MS = 15_000; // while a long pause runs, ask this often
const RETRY_MS = 5000;
const MAX_FIRST_LOAD_RETRIES = 6;

const bannerKind = (type: ProctoringEventType): BannerKind | null => {
  if (type === 'TAB_HIDDEN' || type === 'WINDOW_BLUR') return 'focus';
  if (type === 'SCREENSHOT_KEY') return 'screenshot';
  if (type === 'COPY_ATTEMPT' || type === 'PASTE_ATTEMPT' || type === 'CUT_ATTEMPT') return 'clipboard';
  return null; // CONTEXT_MENU is blocked silently, it costs no warning
};

function httpStatus(err: unknown): number | null {
  const status = (err as { response?: { status?: number } })?.response?.status;
  return typeof status === 'number' ? status : null;
}

export function useFocusGuard({ courseId, lessonId, context, enforce, listening, transport }: Options) {
  const [status, setStatus] = useState<GuardStatus>('idle');
  const [view, setView] = useState<ProctoringView | null>(null);
  /** Client time (Date.now) at which `view` arrived - the base the pause countdown runs from. */
  const [viewAt, setViewAt] = useState(0);
  const [banner, setBanner] = useState<GuardBanner | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptFailed, setAcceptFailed] = useState(false);
  /** Bumped when a load finishes (either way), so a pause / first-load retry timer is always re-armed. */
  const [settled, setSettled] = useState(0);
  const viewRef = useRef<ProctoringView | null>(null);
  viewRef.current = view;
  const lastSent = useRef(new Map<string, number>());
  const seq = useRef(0);
  const firstLoadFailures = useRef(0);

  /** Applies a response only if no newer request was started meanwhile. */
  const apply = useCallback((mySeq: number, next: ProctoringView) => {
    if (mySeq !== seq.current) return false;
    setView(next);
    setViewAt(Date.now());
    return true;
  }, []);

  const load = useCallback(async () => {
    if (!courseId || !enforce) return;
    const mySeq = ++seq.current;
    // Only the very first load hides the page; later reloads (another lesson, the end of a pause) keep what is on screen.
    if (!viewRef.current) setStatus('loading');
    try {
      const next = transport ? await transport.load() : await getProctoringPolicy(courseId, { context, lessonId });
      if (apply(mySeq, next)) {
        firstLoadFailures.current = 0;
        setStatus('ready');
      }
    } catch (err) {
      if (mySeq !== seq.current) return;
      const code = httpStatus(err);
      if (code !== null && code >= 400 && code < 500 && code !== 429) {
        // 401 / 403 / 404: the lesson itself will explain; there is nothing to guard here. (429 = our own rate limit: keep the
        // view and retry like for a server error, it must not switch the guard off.)
        setView({ enabled: false });
        setViewAt(Date.now());
        setStatus('ready');
      } else {
        if (!viewRef.current) firstLoadFailures.current += 1;
        setStatus('error');
      }
    } finally {
      if (mySeq === seq.current) setSettled((n) => n + 1);
    }
  }, [courseId, lessonId, context, enforce, apply, transport]);

  useEffect(() => {
    load();
  }, [load]);

  // The lesson UI saw a 423 from an AI endpoint: the guard's view is stale.
  useEffect(() => {
    const refresh = () => {
      load();
    };
    window.addEventListener(GUARD_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(GUARD_REFRESH_EVENT, refresh);
  }, [load]);

  // First load failed (network / 5xx): keep trying quietly - the page is shown meanwhile unless the caller knows the course is guarded.
  useEffect(() => {
    if (status !== 'error' || viewRef.current || firstLoadFailures.current > MAX_FIRST_LOAD_RETRIES) return;
    const timer = setTimeout(load, RETRY_MS);
    return () => clearTimeout(timer);
  }, [status, settled, load]);

  const report = useCallback(
    async (eventType: ProctoringEventType) => {
      if (!courseId) return;
      const now = Date.now();
      if (now - (lastSent.current.get(eventType) ?? 0) < REPEAT_GAP_MS) return;
      lastSent.current.set(eventType, now);
      const before = viewRef.current;
      const mySeq = ++seq.current;
      try {
        const next = transport ? await transport.report(eventType) : await reportProctoringEvent({ courseId, context, lessonId, eventType });
        if (!apply(mySeq, next)) {
          // Two reports raced and this (older) answer lost: if it carried the pause, ask the server for the real state.
          if (next.enabled && (next.paused || next.limitReached)) load();
          return;
        }
        const kind = bannerKind(eventType);
        if (kind && next.enabled && before?.enabled && (next.warnings > before.warnings || next.limitReached)) {
          setBanner({ kind, count: next.limitReached ? next.maxWarnings : next.warnings, max: next.maxWarnings, limit: !!next.limitReached });
        }
      } catch {
        /* best effort: a lost report must never break the lesson */
      }
    },
    [courseId, lessonId, context, apply, load, transport]
  );

  const acceptRules = useCallback(async () => {
    if (!courseId) return;
    setAccepting(true);
    setAcceptFailed(false);
    const mySeq = ++seq.current;
    try {
      apply(mySeq, transport ? await transport.report('RULES_ACCEPTED') : await reportProctoringEvent({ courseId, context, eventType: 'RULES_ACCEPTED' }));
    } catch {
      setAcceptFailed(true);
    } finally {
      setAccepting(false);
    }
  }, [courseId, context, apply, transport]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), BANNER_MS);
    return () => clearTimeout(timer);
  }, [banner]);

  // While a lesson is paused keep asking the server (it decides when the pause is over, not this PC's clock). Every answer
  // - or failure - re-arms the next check, so one lost request cannot leave the pause screen stuck.
  const pausedRemainingMs = view?.enabled && view.paused ? view.remainingMs : null;
  useEffect(() => {
    if (pausedRemainingMs === null) return;
    const elapsed = Date.now() - viewAt;
    const left = pausedRemainingMs - elapsed;
    const wait = left > POLL_FAR_MS + 1000 ? POLL_FAR_MS : Math.max(1000, left + 400);
    const timer = setTimeout(load, wait);
    return () => clearTimeout(timer);
  }, [pausedRemainingMs, viewAt, settled, load]);

  const active = listening && !!view?.enabled && view.rulesAccepted && !view.paused && (context === 'EXAM' || !!lessonId);

  useEffect(() => {
    if (!active) return;
    const episode = new FocusEpisode();
    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    let fileDialogOpen = false;
    let fileDialogTimer: ReturnType<typeof setTimeout> | null = null;
    let unloading = false;
    const clearBlurTimer = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = null;
    };
    const leave = (type: ProctoringEventType) => {
      if (unloading) return;
      if (episode.leave()) report(type);
    };

    const onVisibility = () => {
      if (document.hidden) {
        // A file picker can take the whole screen (mobile) and a closing page also turns hidden: neither is a violation.
        if (fileDialogOpen || unloading) return;
        clearBlurTimer();
        leave('TAB_HIDDEN');
      } else {
        fileDialogOpen = false;
        if (document.hasFocus()) episode.back();
      }
    };
    const onBlur = () => {
      if (fileDialogOpen) return;
      clearBlurTimer();
      blurTimer = setTimeout(() => leave(document.hidden ? 'TAB_HIDDEN' : 'WINDOW_BLUR'), BLUR_DEBOUNCE_MS);
    };
    const onFocus = () => {
      fileDialogOpen = false;
      clearBlurTimer();
      if (!document.hidden) episode.back();
    };
    // pagehide fires before the page turns hidden while it unloads / goes into the back-forward cache; pageshow resets it.
    // (beforeunload is not used: it also fires for navigations that never unload the page, which would silence the guard.)
    const onPageHide = () => {
      unloading = true;
      clearBlurTimer();
    };
    const onPageShow = () => {
      unloading = false;
    };
    // Choosing a file for an answer may blur the window or hide the page in some browsers: not a violation.
    const onClickCapture = (e: Event) => {
      const target = e.target as Element | null;
      if (target?.closest?.('input[type="file"]')) {
        fileDialogOpen = true;
        if (fileDialogTimer) clearTimeout(fileDialogTimer);
        fileDialogTimer = setTimeout(() => (fileDialogOpen = false), FILE_DIALOG_GRACE_MS);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!isScreenshotShortcut(e)) return;
      e.preventDefault();
      report('SCREENSHOT_KEY');
      // A PrintScreen leaves the picture on the clipboard: replace it (best effort, the browser may refuse).
      navigator.clipboard?.writeText('').catch(() => undefined);
    };
    const block = (type: ProctoringEventType) => (e: Event) => {
      e.preventDefault();
      report(type);
    };
    const onCopy = block('COPY_ATTEMPT');
    const onCut = block('CUT_ATTEMPT');
    const onPaste = block('PASTE_ATTEMPT');
    const onContextMenu = block('CONTEXT_MENU');
    const onDragStart = (e: Event) => e.preventDefault();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKey, true);
    document.addEventListener('copy', onCopy, true);
    document.addEventListener('cut', onCut, true);
    document.addEventListener('paste', onPaste, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('dragstart', onDragStart, true);
    return () => {
      clearBlurTimer();
      if (fileDialogTimer) clearTimeout(fileDialogTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keyup', onKey, true);
      document.removeEventListener('copy', onCopy, true);
      document.removeEventListener('cut', onCut, true);
      document.removeEventListener('paste', onPaste, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('dragstart', onDragStart, true);
    };
  }, [active, report]);

  return { status, view, viewAt, banner, accepting, acceptFailed, acceptRules, retry: load };
}
