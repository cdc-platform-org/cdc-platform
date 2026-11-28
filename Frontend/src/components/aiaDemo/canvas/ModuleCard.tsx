// One Lego module card of the live canvas, as a calm accordion: a coloured accent bar (the Lego
// signature), the number, the topic and the study days; opened it shows the video or text resource,
// the official install page when a program has to be installed, the practical task and a small
// "Ask Aia" mini chat about just this module. The install link comes from the server's fixed list of
// official pages - the model can only pick a tool, never write a URL.
import { FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Check, ChevronDown, FileText, ListChecks, Loader2, Send, Sparkles, Video } from 'lucide-react';
import type { DemoLine, DemoModule } from '../../../services/aiaDemoService';

const ACCENTS = ['#14B8A6', '#6366F1', '#38BDF8', '#A855F7', '#F59E0B', '#EC4899'];

interface Props {
  module: DemoModule;
  index: number;
  defaultOpen?: boolean;
  onAsk: (module: DemoModule, question: string) => Promise<string>;
  /** Tick / untick the module (only for a module of the saved plan, which carries a `status`). */
  onToggle?: (module: DemoModule) => void;
  /** The plan is paused: the tick box is shown but does nothing. */
  locked?: boolean;
  /** The saved mini chat of this module (the server's lines), loaded the first time the chat is opened. */
  loadHistory?: (module: DemoModule) => Promise<DemoLine[]>;
}

interface QA {
  question: string;
  answer: string | null;
  failed?: boolean;
}

// The saved lines are question, answer, question, answer ...: back into the pairs the chat shows.
function pairUp(lines: DemoLine[]): QA[] {
  const out: QA[] = [];
  for (const line of lines) {
    if (line.role === 'guest') out.push({ question: line.text, answer: null });
    else if (out.length > 0 && out[out.length - 1].answer === null) out[out.length - 1].answer = line.text;
  }
  return out;
}

export default function ModuleCard({ module, index, defaultOpen = false, onAsk, onToggle, locked = false, loadHistory }: Props) {
  const { t } = useTranslation('aiaDemo');
  const [expanded, setExpanded] = useState(defaultOpen);
  const [chatOpen, setChatOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<QA[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const accent = ACCENTS[index % ACCENTS.length];
  const saved = module.status !== undefined;
  const completed = module.status === 'COMPLETED';

  // Opening the chat of a saved module shows what was asked before (also after a reload).
  useEffect(() => {
    if (!chatOpen || !saved || historyLoaded || !loadHistory) return;
    let alive = true;
    void loadHistory(module).then((lines) => {
      if (!alive) return;
      setHistoryLoaded(true);
      setThread((prev) => (prev.length === 0 ? pairUp(lines) : prev)); // never overwrite a question asked meanwhile
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatOpen, saved]);

  const days =
    module.startDay === null || module.endDay === null
      ? null
      : module.startDay === module.endDay
        ? t('canvas.modules.day', { n: module.startDay })
        : t('canvas.modules.days', { from: module.startDay, to: module.endDay });
  const ResourceIcon = module.resource.kind === 'video' ? Video : FileText;

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setQuestion('');
    setThread((prev) => [...prev, { question: q, answer: null }]);
    try {
      const answer = await onAsk(module, q);
      setThread((prev) => prev.map((item, i) => (i === prev.length - 1 ? { ...item, answer } : item)));
    } catch {
      setThread((prev) => prev.map((item, i) => (i === prev.length - 1 ? { ...item, failed: true } : item)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li data-testid="module-card" data-module-id={module.id} data-status={module.status ?? 'unsaved'} className="aia-in relative overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.03] transition-colors hover:border-white/[0.14]" style={{ animationDelay: `${index * 65}ms` }}>
      <span aria-hidden="true" className="absolute bottom-3 left-2 top-3 w-1 rounded-full" style={{ backgroundColor: accent, opacity: expanded ? 1 : 0.65 }} />
      <div className="flex items-center">
        {saved && (
          // A sibling of the accordion button (a button inside a button is not valid): the progress tick of this module.
          <button
            type="button"
            role="checkbox"
            aria-checked={completed}
            aria-disabled={locked}
            aria-label={t(completed ? 'canvas.modules.markUndone' : 'canvas.modules.markDone', { title: module.title })}
            title={locked ? t('progress.pausedText') : undefined}
            onClick={() => !locked && onToggle?.(module)}
            data-testid="module-check"
            className={`ml-5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 ${completed ? 'border-teal-400 bg-teal-500 text-[#090C12]' : 'border-white/25 text-transparent hover:border-teal-400/60'} ${locked ? 'cursor-not-allowed opacity-50' : ''}`}
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          data-testid="module-toggle"
          className={`flex min-w-0 flex-1 items-center justify-between gap-4 py-4 pr-5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-400/60 ${saved ? 'pl-3' : 'pl-6'}`}
        >
          <span className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-[#090C12]" style={{ backgroundColor: accent }}>{index + 1}</span>
            <span className={`min-w-0 break-words text-sm font-medium ${completed ? 'text-slate-400 line-through decoration-white/25' : 'text-white'}`}>{module.title}</span>
          </span>
          <span className="flex shrink-0 items-center gap-3 text-xs text-slate-400">
            <span className="hidden text-right sm:block">
              {days && <span data-testid="module-days">{days}</span>}
              {days && ' · '}
              {module.minutes} {t('units.min')}
            </span>
            <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${expanded ? 'rotate-180 text-slate-300' : 'text-slate-500'}`} aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* smooth disclosure: the row height animates from 0fr to 1fr */}
      <div className="grid transition-[grid-template-rows,opacity] duration-300 ease-out" style={{ gridTemplateRows: expanded ? '1fr' : '0fr', opacity: expanded ? 1 : 0, visibility: expanded ? 'visible' : 'hidden' }}>
        <div className="overflow-hidden">
          <div className="space-y-3.5 border-t border-white/[0.05] pb-4 pl-6 pr-5 pt-3.5">
            <p className="text-[11px] text-slate-500 sm:hidden">
              {days && <span>{days} · </span>}
              {module.minutes} {t('units.min')}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-slate-200">
                <ResourceIcon className="h-3.5 w-3.5 shrink-0 text-teal-300" aria-hidden="true" />
                <span className="font-semibold">{t(`canvas.modules.${module.resource.kind}`)}:</span>
                <span className="break-words">{module.resource.title}</span>
              </span>
              {module.installUrl && (
                <a href={module.installUrl} target="_blank" rel="noopener noreferrer" data-testid="module-install" className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 font-medium text-slate-200 transition hover:bg-white/[0.08]">
                  <span aria-hidden="true">↗</span>
                  {t('canvas.modules.install')}
                </a>
              )}
            </div>
            {module.practice && (
              <p className="flex gap-2 text-[13px] leading-relaxed text-slate-400">
                <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />
                <span>
                  <span className="font-medium text-slate-200">{t('canvas.modules.practice')}: </span>
                  {module.practice}
                </span>
              </p>
            )}
            <button type="button" onClick={() => setChatOpen((v) => !v)} aria-expanded={chatOpen} data-testid="module-ask-toggle" className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-500/[0.12] px-3.5 py-1.5 text-[11px] font-semibold text-teal-300 transition hover:bg-teal-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.modules.ask')}
            </button>
            {chatOpen && (
              <div className="rounded-2xl border border-white/[0.07] bg-black/20 p-3" data-testid="module-chat">
                {thread.length > 0 && (
                  <ul className="mb-3 flex flex-col gap-2" aria-live="polite">
                    {thread.map((qa, i) => (
                      <li key={i} className="text-[13px]">
                        <p className="ml-auto w-fit max-w-[92%] break-words rounded-2xl bg-indigo-500/20 px-3 py-1.5 text-slate-100">{qa.question}</p>
                        <p className="mt-1 max-w-[92%] break-words rounded-2xl bg-white/[0.05] px-3 py-1.5 text-slate-200">{qa.failed ? t('canvas.modules.askError') : (qa.answer ?? t('canvas.modules.thinking'))}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={ask} className="flex gap-2">
                  <input value={question} onChange={(e) => setQuestion(e.target.value.slice(0, 400))} placeholder={t('canvas.modules.askPlaceholder')} aria-label={t('canvas.modules.askPlaceholder')} disabled={busy} className="min-w-0 flex-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-3.5 py-2 text-[13px] text-white placeholder:text-slate-500 focus:border-teal-400/40 focus:outline-none" />
                  <button type="submit" disabled={busy || !question.trim()} aria-label={t('canvas.modules.askSend')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-500 text-[#090C12] transition hover:bg-teal-400 disabled:opacity-40">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
