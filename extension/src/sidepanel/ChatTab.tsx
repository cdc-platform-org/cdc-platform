/**
 * Help-chat tab: same transport as the corner button (background 'chat' message). Reads the
 * page context (app, selected cell, formula, visible error) from the active Office tab first;
 * "Show me" sends the answer's steps to the page, played by the guidance engine. Server answers
 * show their sources (Microsoft Learn links), a matching lesson, and thumbs up/down ('rate').
 */
import { useRef, useState } from 'react';
import { BookOpen, ExternalLink, Pointer, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { Lang } from '../lessons/types';
import type { ChatResponse } from '../chat/types';
import { getLesson } from '../lessons';
import { tr } from '../shared/i18n';
import { send, type ChatResult, type PageContext } from '../shared/messages';
import { s } from './strings';

interface Line {
  who: 'me' | 'bot';
  text: string;
  res?: ChatResponse;
  rated?: 1 | -1;
}

export function ChatTab({ lang, onOpenLesson }: { lang: Lang; onOpenLesson: (id: string) => void }) {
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
      push({ who: 'bot', text: res.response.answer, res: res.response });
    } else push({ who: 'bot', text: res.error === 'limit' ? tr('limitReached', lang) : res.error === 'auth' ? tr('authError', lang) : tr('chatError', lang) });
  };

  const rate = (i: number, logId: string, rating: 1 | -1) => {
    setLines((prev) => prev.map((l, j) => (j === i ? { ...l, rated: rating } : l)));
    void send({ type: 'rate', logId, rating }).catch(() => {});
  };

  return (
    <div className="chatTab">
      <div className="msgs" ref={listRef} aria-live="polite">
        <div className="msg bot intro">
          <Sparkles size={16} aria-hidden="true" /> {s('chatIntro', lang)}
        </div>
        {lines.map((l, i) => {
          const lesson = l.res?.lessonId ? getLesson(l.res.lessonId) : undefined;
          return (
            <div key={i} className={`msg ${l.who}`}>
              {l.text}
              {l.res?.showMe?.length ? (
                <button type="button" className="showMe" onClick={() => void send({ type: 'playSteps', steps: l.res!.showMe!, lang })}>
                  <Pointer size={14} aria-hidden="true" /> {tr('showMe', lang)}
                </button>
              ) : null}
              {lesson ? (
                <button type="button" className="showMe" onClick={() => onOpenLesson(lesson.id)}>
                  <BookOpen size={14} aria-hidden="true" /> {s('openLesson', lang)}: {lesson.title[lang]}
                </button>
              ) : null}
              {l.res?.sources?.length ? (
                <div className="sources">
                  <span>{tr('sources', lang)}:</span>
                  {l.res.sources.map((src) => (
                    <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer">
                      {src.title} <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              ) : null}
              {l.res?.logId ? (
                <div className="rate" role="group" aria-label={tr('helpful', lang)}>
                  {l.rated ? (
                    <span className="tiny">{tr('thanks', lang)}</span>
                  ) : (
                    <>
                      <button type="button" className="ghost icon" title={tr('helpful', lang)} aria-label={tr('helpful', lang)} onClick={() => rate(i, l.res!.logId!, 1)}>
                        <ThumbsUp size={14} />
                      </button>
                      <button type="button" className="ghost icon" title={tr('notHelpful', lang)} aria-label={tr('notHelpful', lang)} onClick={() => rate(i, l.res!.logId!, -1)}>
                        <ThumbsDown size={14} />
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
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
