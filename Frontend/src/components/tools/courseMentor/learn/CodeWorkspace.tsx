/**
 * Embedded code workspace of a mentor coding task (TaskCard.tsx): the student writes, runs and submits code without leaving
 * the lesson page. Desktop: editor and live result side by side; tablets/phones: tabs (task / editor / output).
 * "Maximize" turns it into a full-screen panel with the task text docked beside the editor.
 * HTML/CSS/JavaScript run in the same sandboxed iframe as the Code Studio (courses/codeStudio/previewDoc.ts); other languages
 * (Python, Java, SQL...) have no browser runner, so there the mentor reads the code (the Run button is replaced by a note).
 * "Check my code" calls onSubmit with the code + the output of the last run (codeWorkspaceLib.buildAnswer).
 * Also the lesson's practice editor (TheoryPanel.tsx): no onSubmit / taskPanel (nothing is graded) and `live`: once the student
 * pressed Run, the HTML result follows the code a moment after typing stops, as in the Code Studio (FrontendLab.tsx).
 * Never before that first Run: the sample there is model-written, so it does not execute just because the page was opened.
 */
import { KeyboardEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Eraser, Loader2, Maximize2, Minimize2, Play, RotateCcw, Send } from 'lucide-react';
import { ConsoleLine, MAX_CONSOLE_LINES, buildPreviewDoc, isBridgeMessage, newRunToken } from '../../../courses/codeStudio/previewDoc';
import { buildAnswer, previewParts, runModeOf } from './codeWorkspaceLib';

interface Props {
  code: string;
  onChange: (code: string) => void;
  starter: string;
  language?: string;
  readOnly: boolean;
  busy?: boolean;
  /** Without onSubmit (practice editor) there is no check button. */
  submitLabel?: string;
  onSubmit?: (answer: string) => void;
  /** The task text, shown beside the editor when maximized and in the "task" tab on small screens. */
  taskPanel?: ReactNode;
  /** HTML mode: after the first "Run", re-render the result a moment after typing stops instead of only on "Run". */
  live?: boolean;
}

const LIVE_DELAY_MS = 500; // same pause as the Code Studio's live result

type Pane = 'task' | 'editor' | 'output';
const COLORS = { log: 'text-slate-200', info: 'text-sky-300', warn: 'text-amber-300', error: 'text-rose-300' } as const;

export default function CodeWorkspace({ code, onChange, starter, language, readOnly, busy = false, submitLabel, onSubmit, taskPanel, live = false }: Props) {
  const { t } = useTranslation('courseMentor');
  const [open, setOpen] = useState(true);
  const [max, setMax] = useState(false);
  const [pane, setPane] = useState<Pane>('editor');
  const [run, setRun] = useState({ token: newRunToken(), doc: '' });
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const mode = useMemo(() => runModeOf(language, code), [language, code]);
  // Live mode starts with the student's first Run; lastRun = the code now in the preview (no second render of the same code).
  const [armed, setArmed] = useState(false);
  const lastRun = useRef<string | null>(null);

  const runCode = useCallback(() => {
    if (!mode) return;
    const token = newRunToken();
    const p = previewParts(mode, code);
    lastRun.current = code;
    setLines([]);
    setRun({ token, doc: buildPreviewDoc(p.html, p.css, p.js, token) });
    setPane('output');
    setArmed(true);
  }, [mode, code]);

  // Live HTML result after the first Run: re-rendered after each pause in typing. The pane is left alone (no jump on phones).
  useEffect(() => {
    if (!live || !armed || mode !== 'html' || code === lastRun.current) return undefined;
    const timer = window.setTimeout(() => {
      if (code === lastRun.current) return; // Run was pressed during the pause: that run already shows this code
      const p = previewParts('html', code);
      const token = newRunToken();
      lastRun.current = code;
      setLines([]);
      setRun({ token, doc: buildPreviewDoc(p.html, p.css, p.js, token) });
    }, LIVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [live, armed, mode, code]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow || !isBridgeMessage(e.data, run.token)) return;
      const { level, text } = e.data;
      setLines((old) => [...old, { level, text }].slice(-MAX_CONSOLE_LINES));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [run.token]);

  // Escape leaves the maximized view; the page behind does not scroll while it is open.
  useEffect(() => {
    if (!max) return undefined;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setMax(false); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [max]);

  const onTab = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const el = e.currentTarget;
    const { selectionStart: s, selectionEnd: end, value } = el;
    onChange(`${value.slice(0, s)}  ${value.slice(end)}`);
    requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-2.5 text-sm font-bold text-cdc-ink cursor-pointer">
        <Play className="w-4 h-4" aria-hidden />{t('learn.code.open')}
      </button>
    );
  }

  const tabs: Pane[] = max && taskPanel ? ['task', 'editor', 'output'] : ['editor', 'output'];
  const tabLabel = (p: Pane) => t(`learn.code.tab.${p}`);
  const show = (p: Pane) => (pane === p ? 'flex' : 'hidden');
  // lg+: editor | output side by side (the task docks left only when maximized); below lg: one pane at a time.
  const grid = max && taskPanel ? 'lg:grid lg:grid-cols-[320px_1fr_1fr]' : 'lg:grid lg:grid-cols-2';

  const editor = (
    <div className={`${show('editor')} lg:flex flex-col min-h-0 bg-[#0d1117] p-2`}>
      <textarea
        value={code}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onTab}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label={t('learn.code.editorLabel')}
        className={`w-full flex-1 resize-y rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-cyan-500 focus:outline-none ${max ? 'min-h-[50vh]' : 'min-h-[260px]'}`}
      />
    </div>
  );

  const output = (
    <div className={`${show('output')} lg:flex flex-col min-h-0 bg-slate-950`}>
      {mode ? (
        <>
          <iframe ref={frameRef} title={t('learn.code.output')} sandbox="allow-scripts" srcDoc={run.doc}
            className={`w-full border-none bg-white ${max ? 'min-h-[40vh] flex-1' : 'min-h-[160px]'}`} />
          <div className="border-t border-slate-800 bg-[#0a0d12]">
            <div className="flex items-center justify-between px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {t('learn.code.output')} {lines.length > 0 && `(${lines.length})`}
              <button type="button" onClick={() => setLines([])} className="inline-flex items-center gap-1 border-none bg-transparent text-[10px] font-bold uppercase text-slate-400 cursor-pointer">
                <Eraser className="h-3 w-3" aria-hidden />{t('learn.code.clear')}
              </button>
            </div>
            <div className="max-h-40 min-h-[56px] overflow-y-auto px-3 pb-2 font-mono text-[11px]" role="log" aria-label={t('learn.code.output')}>
              {lines.length === 0 ? <p className="text-slate-500">{t('learn.code.outputEmpty')}</p> : lines.map((l, i) => (
                <p key={i} className={`whitespace-pre-wrap break-words py-0.5 ${COLORS[l.level]}`}>{l.level === 'error' ? '✖ ' : l.level === 'warn' ? '⚠ ' : '› '}{l.text}</p>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="p-4 text-xs text-slate-300">{t('learn.code.noRun')}</p>
      )}
    </div>
  );

  const body = (
    <div className={`flex flex-col rounded-xl border border-slate-800 overflow-hidden ${max ? 'h-full' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#11161d] px-3 py-2 text-xs">
        <div className={`flex gap-1 lg:hidden`} role="tablist">
          {tabs.map((p) => (
            <button key={p} type="button" role="tab" aria-selected={pane === p} onClick={() => setPane(p)}
              className={`cursor-pointer rounded-md border-none px-3 py-1.5 font-bold ${pane === p ? 'bg-cyan-600 text-white' : 'bg-slate-800 text-slate-300'}`}>{tabLabel(p)}</button>
          ))}
        </div>
        <span className="hidden lg:inline font-bold text-slate-300">{t('learn.code.title')}{language ? ` · ${language}` : ''}</span>
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {mode && (
            <button type="button" onClick={runCode} className="inline-flex items-center gap-1 rounded-lg border-none bg-slate-800 px-3 py-1.5 font-bold text-emerald-300 cursor-pointer">
              <Play className="h-3.5 w-3.5" aria-hidden />{t('learn.code.run')}
            </button>
          )}
          {!readOnly && (
            <button type="button" onClick={() => { if (window.confirm(t('learn.code.resetConfirm'))) onChange(starter); }}
              className="inline-flex items-center gap-1 rounded-lg border-none bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-300 cursor-pointer">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />{t('learn.code.reset')}
            </button>
          )}
          <button type="button" onClick={() => setMax((v) => !v)} aria-pressed={max} aria-label={max ? t('learn.code.restore') : t('learn.code.maximize')}
            className="inline-flex items-center gap-1 rounded-lg border-none bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-300 cursor-pointer">
            {max ? <Minimize2 className="h-3.5 w-3.5" aria-hidden /> : <Maximize2 className="h-3.5 w-3.5" aria-hidden />}
            <span className="hidden sm:inline">{max ? t('learn.code.restore') : t('learn.code.maximize')}</span>
          </button>
          {!max && (
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border-none bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-300 cursor-pointer">{t('learn.code.close')}</button>
          )}
          {!readOnly && onSubmit && (
            <button type="button" onClick={() => onSubmit(buildAnswer(code, lines))} disabled={busy || !code.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg border-none bg-emerald-600 px-3.5 py-1.5 font-bold text-white cursor-pointer disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />}{submitLabel}
            </button>
          )}
        </div>
      </div>
      <div className={`${grid} flex-1 min-h-0 flex flex-col`}>
        {max && taskPanel && <div className={`${show('task')} lg:block overflow-y-auto bg-cdc-bg p-4 lg:border-r lg:border-slate-800`}>{taskPanel}</div>}
        {editor}
        {output}
      </div>
    </div>
  );

  return max
    ? <div role="dialog" aria-modal="true" aria-label={t('learn.code.title')} className="fixed inset-0 z-[80] bg-slate-950/90 p-2 sm:p-4"><div className="h-full">{body}</div></div>
    : body;
}
