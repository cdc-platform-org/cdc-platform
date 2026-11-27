// One Lego module card of the live canvas: topic, study days and time, the video or
// text resource, the official install page when a program has to be installed, the
// practical task, and a small "Ask Aia" mini chat about just this module (one short
// written answer per question). The install link comes from the server's fixed list
// of official pages - the model can only pick a tool, never write a URL.
import { FormEvent, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Download, FileText, ListChecks, Loader2, MessageCircle, Send, Video } from 'lucide-react';
import type { DemoModule } from '../../../services/aiaDemoService';

interface Props {
  module: DemoModule;
  index: number;
  onAsk: (module: DemoModule, question: string) => Promise<string>;
}

interface QA {
  question: string;
  answer: string | null;
  failed?: boolean;
}

export default function ModuleCard({ module, index, onAsk }: Props) {
  const { t } = useTranslation('aiaDemo');
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<QA[]>([]);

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
    <li data-testid="module-card" data-module-id={module.id} className="aia-in rounded-2xl border border-white/10 bg-slate-900/60 p-4" style={{ animationDelay: `${index * 80}ms` }}>
      <div className="flex items-start gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-indigo-500 text-sm font-extrabold text-slate-950">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <h4 className="break-words text-sm font-bold text-white sm:text-base">{module.title}</h4>
          <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold text-cyan-200">
            {days && <span data-testid="module-days">{days}</span>}
            <span>
              {module.minutes} {t('units.min')}
            </span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-200">
          <ResourceIcon className="h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden="true" />
          <span className="font-semibold">{t(`canvas.modules.${module.resource.kind}`)}:</span>
          <span className="break-words">{module.resource.title}</span>
        </span>
        {module.installUrl && (
          <a
            href={module.installUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="module-install"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-400/20"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t('canvas.modules.install')}
          </a>
        )}
      </div>

      {module.practice && (
        <p className="mt-3 flex gap-2 text-sm leading-relaxed text-slate-300">
          <ListChecks className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />
          <span>
            <span className="font-semibold text-slate-100">{t('canvas.modules.practice')}: </span>
            {module.practice}
          </span>
        </p>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-testid="module-ask-toggle"
        className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
      >
        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
        {t('canvas.modules.ask')}
      </button>

      {open && (
        <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/60 p-3" data-testid="module-chat">
          {thread.length > 0 && (
            <ul className="mb-3 flex flex-col gap-2" aria-live="polite">
              {thread.map((qa, i) => (
                <li key={i} className="text-sm">
                  <p className="ml-auto w-fit max-w-[92%] break-words rounded-xl bg-indigo-500/25 px-3 py-1.5 text-slate-100">{qa.question}</p>
                  <p className="mt-1 max-w-[92%] break-words rounded-xl bg-white/5 px-3 py-1.5 text-slate-200">
                    {qa.failed ? t('canvas.modules.askError') : (qa.answer ?? t('canvas.modules.thinking'))}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={ask} className="flex gap-2">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value.slice(0, 400))}
              placeholder={t('canvas.modules.askPlaceholder')}
              aria-label={t('canvas.modules.askPlaceholder')}
              disabled={busy}
              className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button type="submit" disabled={busy || !question.trim()} aria-label={t('canvas.modules.askSend')} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
            </button>
          </form>
        </div>
      )}
    </li>
  );
}
