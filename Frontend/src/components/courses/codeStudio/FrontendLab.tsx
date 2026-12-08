/**
 * The front-end half of the Code Studio (CodeSqlStudio.tsx holds the mode switch and the SQL lab):
 * HTML / CSS / JS tabs on the left, the live result on the right (a sandboxed iframe, previewDoc.ts), the console below.
 * Hybrid storage: every change is saved to this device's localStorage (codeDraft.ts, no server request); the server only gets
 * the code when the learner presses "save and hand in" - for a personal-course lesson (?lesson=<id>) the code itself goes to
 * /api/personal-courses/lessons/:id/code-submission (max 150 KB), elsewhere the older `onSubmitFile` hand-in (an .html file) is kept.
 * The Aia guided tour (CodeStudioTour.tsx) points at the elements marked `data-code-tour`.
 * The editor is a plain textarea on purpose: no heavy editor bundle for a beginners' sandbox.
 */
import { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Eraser, Play, RotateCcw, Upload } from 'lucide-react';
import { problemOf, submitLessonCode } from '../../../services/personalCourseService';
import { CODE_MAX_BYTES, codeBytes, loadDraft, saveDraft } from './codeDraft';
import { ConsoleLine, MAX_CONSOLE_LINES, buildPreviewDoc, isBridgeMessage, newRunToken } from './previewDoc';
import { codeStudioStrings } from './strings';
import CodeStudioTour from './CodeStudioTour';

type Tab = 'html' | 'css' | 'js';
export interface StarterCode { html: string; css: string; js: string }

interface Props {
  lang: string;
  starter: StarterCode;
  /** A personal-course lesson: drafts are kept per lesson and "hand in" sends the code to that lesson. */
  lessonId?: string | null;
  /** Hand-in outside personal courses (course player): the work as one .html file. */
  onSubmitFile?: (file: File) => Promise<void>;
  tour?: boolean;
  taskText?: string | null;
}

const TABS: Array<{ id: Tab; label: string; color: string }> = [
  { id: 'html', label: 'HTML', color: 'text-cyan-300 border-cyan-400' },
  { id: 'css', label: 'CSS', color: 'text-purple-300 border-purple-400' },
  { id: 'js', label: 'JavaScript', color: 'text-amber-300 border-amber-400' },
];
const PREVIEW_DELAY_MS = 500;
const SAVE_DELAY_MS = 600;
const kb = (bytes: number) => Math.ceil(bytes / 102.4) / 10;
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function FrontendLab({ lang, starter, lessonId, onSubmitFile, tour, taskText }: Props) {
  const t = codeStudioStrings(lang);
  const [code, setCode] = useState<StarterCode>(starter);
  const [tab, setTab] = useState<Tab>('html');
  const [run, setRun] = useState(() => ({ token: newRunToken(), doc: '' }));
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [restored, setRestored] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState(!!tour);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // The draft of this lesson (or the free draft) comes back first, before anything is saved over it.
  useEffect(() => {
    const draft = loadDraft(lessonId);
    if (draft) {
      setCode({ html: draft.html, css: draft.css, js: draft.js });
      setSavedAt(draft.savedAt || null);
      setRestored(true);
    }
    setLoaded(true);
  }, [lessonId]);

  // Local autosave, debounced: zero server requests while typing.
  useEffect(() => {
    if (!loaded) return undefined;
    const timer = window.setTimeout(() => {
      const at = saveDraft(lessonId, code);
      setStorageBlocked(at === null);
      if (at !== null) setSavedAt(at);
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [code, lessonId, loaded]);

  const rerun = useCallback((c: StarterCode) => {
    const token = newRunToken();
    setLines([]);
    setRun({ token, doc: buildPreviewDoc(c.html, c.css, c.js, token) });
  }, []);

  // The preview follows the code a moment after typing stops (not on every key, so half-typed JS does not flood the console).
  useEffect(() => {
    const timer = window.setTimeout(() => rerun(code), run.doc ? PREVIEW_DELAY_MS : 0);
    return () => window.clearTimeout(timer);
    // run.doc only decides the first, immediate run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, rerun]);

  // Console lines from the current run of OUR iframe only.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow || !isBridgeMessage(e.data, run.token)) return;
      const { level, text } = e.data;
      setLines((old) => [...old, { level, text }].slice(-MAX_CONSOLE_LINES));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [run.token]);

  const bytes = useMemo(() => codeBytes(code), [code]);

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const el = e.currentTarget;
    const { selectionStart: s, selectionEnd: end, value } = el;
    const next = `${value.slice(0, s)}  ${value.slice(end)}`;
    setCode((c) => ({ ...c, [tab]: next }));
    requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
  }

  function reset() {
    if (!window.confirm(t.resetConfirm)) return;
    setCode(starter);
    setRestored(false);
  }

  async function handIn() {
    setError(null);
    if (!code.html.trim() && !code.css.trim() && !code.js.trim()) return setError(t.empty);
    if (bytes > CODE_MAX_BYTES) return setError(t.tooBig(kb(bytes), CODE_MAX_BYTES / 1024));
    setSubmitting(true);
    try {
      if (lessonId) {
        const res = await submitLessonCode(lessonId, code);
        setSubmittedAt(Date.parse(res.submittedAt));
      } else if (onSubmitFile) {
        const doc = `<!doctype html><html><head><meta charset="utf-8"><style>${code.css}</style></head><body>${code.html}<script>${code.js}<\/script></body></html>`;
        await onSubmitFile(new File([doc], `frontend-lab-${Date.now()}.html`, { type: 'text/html' }));
        setSubmittedAt(Date.now());
      }
    } catch (err) {
      const p = problemOf(err);
      setError(p.code === 'LESSON_NOT_OPENED' ? t.notOpened : p.code === 'LOCKED' || p.code === 'COURSE_CLOSED' ? t.locked : p.status === 413 || p.code === 'BAD_CODE' ? t.tooBig(kb(bytes), CODE_MAX_BYTES / 1024) : t.submitFailed);
    } finally {
      setSubmitting(false);
    }
  }

  const canHandIn = !!lessonId || !!onSubmitFile;
  const consoleColor = { log: 'text-slate-200', info: 'text-sky-300', warn: 'text-amber-300', error: 'text-rose-300' } as const;

  return (
    <div ref={rootRef}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#11161d] px-3 py-2 text-xs">
        <div className="flex items-center gap-1" role="tablist" data-code-tour="tabs">
          {TABS.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)}
              className={`cursor-pointer rounded-t-md border-b-2 bg-transparent px-3 py-1.5 font-bold ${tab === x.id ? x.color : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span data-code-tour="autosave" className={`text-[11px] ${storageBlocked ? 'text-amber-300' : 'text-slate-400'}`}>
            {storageBlocked ? t.notSavedLocal : savedAt ? t.savedLocal(clock(savedAt)) : ''}
          </span>
          <button type="button" onClick={() => setTourOpen(true)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-none bg-slate-800 px-2.5 py-1.5 font-semibold text-cyan-300 hover:bg-slate-700">
            <Compass className="h-3.5 w-3.5" aria-hidden /> {t.guide}
          </button>
          <button type="button" onClick={reset} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-none bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-300 hover:bg-slate-700">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t.reset}
          </button>
          {canHandIn && (
            <button type="button" data-code-tour="submit" onClick={() => void handIn()} disabled={submitting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-none bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
              <Upload className="h-3.5 w-3.5" aria-hidden /> {submitting ? t.submitting : t.submit}
            </button>
          )}
        </div>
      </div>

      {(restored || error || submittedAt) && (
        <div className="space-y-1 border-b border-slate-800 bg-slate-950 px-3 py-2 text-xs" aria-live="polite">
          {restored && !error && !submittedAt && <p className="text-slate-400">{t.restored}</p>}
          {submittedAt && !error && <p role="status" className="font-semibold text-emerald-400">✓ {t.submitted(clock(submittedAt))}</p>}
          {error && <p role="alert" className="text-rose-300">{error}</p>}
        </div>
      )}

      <div className="grid min-h-[440px] grid-cols-1 lg:grid-cols-2">
        <div className="flex flex-col border-slate-800 bg-[#0d1117] p-3 lg:border-r">
          <textarea
            data-code-tour="editor"
            aria-label={TABS.find((x) => x.id === tab)?.label}
            value={code[tab]}
            onChange={(e) => setCode((c) => ({ ...c, [tab]: e.target.value }))}
            onKeyDown={onKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            className="min-h-[400px] w-full flex-1 resize-y rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-cyan-500 focus:outline-none"
          />
          <p className={`mt-1 text-right text-[10px] ${bytes > CODE_MAX_BYTES ? 'text-rose-300' : 'text-slate-500'}`}>{t.size(kb(bytes), CODE_MAX_BYTES / 1024)}</p>
        </div>
        <div className="flex flex-col bg-slate-950" data-code-tour="preview">
          <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {t.preview}
            <button type="button" onClick={() => rerun(code)} className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent text-[10px] font-bold uppercase text-emerald-400 hover:text-emerald-300">
              <Play className="h-3 w-3" aria-hidden /> {t.run}
            </button>
          </div>
          <iframe ref={frameRef} title={t.preview} sandbox="allow-scripts" srcDoc={run.doc} className="min-h-[400px] w-full flex-1 border-none bg-white" />
        </div>
      </div>

      <div data-code-tour="console" className="border-t border-slate-800 bg-[#0a0d12]">
        <div className="flex items-center justify-between px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          {t.console} {lines.length > 0 && `(${lines.length})`}
          <button type="button" onClick={() => setLines([])} className="inline-flex cursor-pointer items-center gap-1 border-none bg-transparent text-[10px] font-bold uppercase text-slate-400 hover:text-slate-200">
            <Eraser className="h-3 w-3" aria-hidden /> {t.clearConsole}
          </button>
        </div>
        <div className="max-h-44 min-h-[72px] overflow-y-auto px-3 pb-2 font-mono text-[11px]" role="log" aria-label={t.console}>
          {lines.length === 0 ? (
            <p className="text-slate-500">{t.consoleEmpty}</p>
          ) : (
            lines.map((l, i) => (
              <p key={i} className={`whitespace-pre-wrap break-words border-b border-slate-900 py-0.5 ${consoleColor[l.level]}`}>
                {l.level === 'error' ? '✖ ' : l.level === 'warn' ? '⚠ ' : '› '}{l.text}
              </p>
            ))
          )}
        </div>
      </div>

      {tourOpen && <CodeStudioTour lang={lang} root={rootRef} taskText={taskText} withSubmit={canHandIn} onClose={() => setTourOpen(false)} />}
    </div>
  );
}
