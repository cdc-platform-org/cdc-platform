// One Lego module of the live canvas, as a row of a tracklist: a vector brick badge with the number (the
// Lego signature, one logo-family colour per module), the topic and the study days; opened it shows the video
// or text resource, the official install page when a program has to be installed, the practical task and a
// small "Ask Aia" mini chat about just this module. The install link comes from the server's fixed list of
// official pages - the model can only pick a tool, never write a URL. The badge art is in ../art/Brick.tsx.
import { FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ArrowUpRight, Check, ChevronDown, FileText, ListChecks, Loader2, Send, Sparkles, Video } from 'lucide-react';
import type { DemoLine, DemoModule } from '../../../services/aiaDemoService';
import { BrickBadge } from '../art/Brick';

const ACCENTS = ['#22D3EE', '#A78BFA', '#E879F9', '#38BDF8', '#C4B5FD', '#F0ABFC'];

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
    <li
      data-testid="module-card"
      data-module-id={module.id}
      data-status={module.status ?? 'unsaved'}
      className={`aia-in relative overflow-hidden rounded-2xl border transition-colors ${expanded ? 'border-white/[0.14] bg-white/[0.065]' : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.06]'}`}
      style={{ animationDelay: `${index * 65}ms` }}
    >
      {/* the accent of the module: a thin glowing edge on the left, brighter while the row is open */}
      <span aria-hidden="true" className="absolute inset-y-3 left-0 w-[3px] rounded-r-full transition-opacity" style={{ backgroundColor: accent, opacity: expanded ? 1 : 0.4, boxShadow: expanded ? `0 0 14px ${accent}` : 'none' }} />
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
            className={`ml-4 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70 ${completed ? 'border-transparent bg-gradient-to-br from-aia-cyan to-aia-violet text-aia-night' : 'border-white/30 text-transparent hover:border-aia-cyan/70'} ${locked ? 'cursor-not-allowed opacity-50' : ''}`}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          data-testid="module-toggle"
          className={`flex min-w-0 flex-1 items-center justify-between gap-4 py-3 pr-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-aia-cyan/70 ${saved ? 'pl-3' : 'pl-4'}`}
        >
          <span className="flex min-w-0 items-center gap-3.5">
            <BrickBadge n={index + 1} color={accent} className="h-9 w-9 shrink-0" />
            <span className={`min-w-0 break-words text-sm font-semibold ${completed ? 'text-aia-faint line-through decoration-white/25' : 'text-white'}`}>{module.title}</span>
          </span>
          <span className="flex shrink-0 items-center gap-3 text-xs text-aia-mute">
            <span className="hidden text-right sm:block">
              {days && <span data-testid="module-days">{days}</span>}
              {days && ' · '}
              {module.minutes} {t('units.min')}
            </span>
            <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${expanded ? 'rotate-180 text-aia-cyan-soft' : 'text-aia-faint'}`} aria-hidden="true" />
          </span>
        </button>
      </div>

      {/* smooth disclosure: the row height animates from 0fr to 1fr */}
      <div className="grid transition-[grid-template-rows,opacity] duration-300 ease-out" style={{ gridTemplateRows: expanded ? '1fr' : '0fr', opacity: expanded ? 1 : 0, visibility: expanded ? 'visible' : 'hidden' }}>
        <div className="overflow-hidden">
          <div className="space-y-3.5 border-t border-white/[0.07] pb-4 pl-5 pr-5 pt-3.5">
            <p className="text-[11px] text-aia-faint sm:hidden">
              {days && <span>{days} · </span>}
              {module.minutes} {t('units.min')}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-aia-ink">
                <ResourceIcon className="h-3.5 w-3.5 shrink-0 text-aia-cyan-soft" aria-hidden="true" />
                <span className="font-semibold">{t(`canvas.modules.${module.resource.kind}`)}:</span>
                <span className="break-words">{module.resource.title}</span>
              </span>
              {module.installUrl && (
                <a href={module.installUrl} target="_blank" rel="noopener noreferrer" data-testid="module-install" className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 font-medium text-aia-ink transition hover:bg-white/[0.1] focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70">
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('canvas.modules.install')}
                </a>
              )}
            </div>
            {module.practice && (
              <p className="flex gap-2 text-[13px] leading-relaxed text-aia-mute">
                <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-aia-violet-soft" aria-hidden="true" />
                <span>
                  <span className="font-semibold text-aia-ink">{t('canvas.modules.practice')}: </span>
                  {module.practice}
                </span>
              </p>
            )}
            <button type="button" onClick={() => setChatOpen((v) => !v)} aria-expanded={chatOpen} data-testid="module-ask-toggle" className="inline-flex items-center gap-1.5 rounded-full border border-aia-cyan/35 bg-aia-cyan/[0.1] px-3.5 py-1.5 text-[11px] font-semibold text-aia-cyan-soft transition hover:bg-aia-cyan/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t('canvas.modules.ask')}
            </button>
            {chatOpen && (
              <div className="rounded-2xl border border-white/[0.08] bg-aia-night/50 p-3" data-testid="module-chat">
                {thread.length > 0 && (
                  <ul className="mb-3 flex flex-col gap-2" aria-live="polite">
                    {thread.map((qa, i) => (
                      <li key={i} className="text-[13px]">
                        <p className="ml-auto w-fit max-w-[92%] break-words rounded-2xl rounded-br-md bg-gradient-to-br from-aia-violet/45 to-aia-indigo/40 px-3 py-1.5 text-white">{qa.question}</p>
                        <p className="mt-1 max-w-[92%] break-words rounded-2xl rounded-tl-md bg-white/[0.07] px-3 py-1.5 text-aia-ink">{qa.failed ? t('canvas.modules.askError') : (qa.answer ?? t('canvas.modules.thinking'))}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={ask} className="flex gap-2">
                  <input value={question} onChange={(e) => setQuestion(e.target.value.slice(0, 400))} placeholder={t('canvas.modules.askPlaceholder')} aria-label={t('canvas.modules.askPlaceholder')} disabled={busy} className="min-w-0 flex-1 rounded-full border border-white/[0.1] bg-white/[0.05] px-3.5 py-2 text-[13px] text-white placeholder:text-aia-faint focus:border-aia-cyan/50 focus:outline-none" />
                  <button type="submit" disabled={busy || !question.trim()} aria-label={t('canvas.modules.askSend')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-aia-night transition hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/80 disabled:opacity-40 disabled:hover:scale-100">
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
