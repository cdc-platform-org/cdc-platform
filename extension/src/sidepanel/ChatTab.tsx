/**
 * Help-chat tab: same transport as the corner button (background 'chat' message). Reads the
 * page context (app, selected cell, formula, visible error) from the active Office tab first;
 * "Show me" sends the answer's steps to the page, played by the guidance engine.
 */
import { useRef, useState } from 'react';
import { Pointer, Send, Sparkles } from 'lucide-react';
import type { Lang, LessonStep } from '../lessons/types';
import { tr } from '../shared/i18n';
import { send, type ChatResult, type PageContext } from '../shared/messages';
import { s } from './strings';

interface Line {
  who: 'me' | 'bot';
  text: string;
  showMe?: LessonStep[];
}

export function ChatTab({ lang }: { lang: Lang }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [mock, setMock] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const push = (l: Line) => {
    setLines((prev) => [...prev, l]);
    setTimeout(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }), 0);
  };

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = q.trim();
    if (question.length < 2 || busy) return;
    setQ('');
    push({ who: 'me', text: question });
    setBusy(true);
    const ctx = (await send<PageContext | null>({ type: 'getContext' }).catch(() => null)) ?? { app: 'other', selectedCell: null, formulaBarText: null, visibleError: null };
    const res = await send<ChatResult>({ type: 'chat', request: { ...ctx, question, lang } }).catch(() => ({ ok: false, error: 'network' }) as ChatResult);
    setBusy(false);
    if (res.ok) {
      setMock(!!res.response.mock);
      push({ who: 'bot', text: res.response.answer, showMe: res.response.showMe });
    } else push({ who: 'bot', text: res.error === 'limit' ? tr('limitReached', lang) : tr('chatError', lang) });
  };

  return (
    <div className="chatTab">
      <div className="msgs" ref={listRef} aria-live="polite">
        <div className="msg bot intro">
          <Sparkles size={16} aria-hidden="true" /> {s('chatIntro', lang)}
        </div>
        {lines.map((l, i) => (
          <div key={i} className={`msg ${l.who}`}>
            {l.text}
            {l.showMe?.length ? (
              <button type="button" className="showMe" onClick={() => void send({ type: 'playSteps', steps: l.showMe!, lang })}>
                <Pointer size={14} aria-hidden="true" /> {tr('showMe', lang)}
              </button>
            ) : null}
          </div>
        ))}
        {busy && <div className="msg bot muted">{tr('thinking', lang)}</div>}
      </div>
      <p className="tiny">
        {mock ? `${tr('mockNote', lang)} ` : ''}
        {s('privacy', lang)}
      </p>
      <form className="ask" onSubmit={(e) => void ask(e)}>
        <input value={q} maxLength={600} placeholder={tr('askPlaceholder', lang)} aria-label={tr('askTutor', lang)} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className="primary icon" aria-label={tr('askTutor', lang)} disabled={busy}>
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
