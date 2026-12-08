/**
 * "Lego Aia" - the personal AI mentor inside a lesson. The server builds what Aia knows each turn (the learner's level, the course goal and
 * deadline, THIS lesson's material, progress, and a sliding window of the chat with older turns summarized), so the browser only sends the
 * new message. Text is never parsed as HTML; mentor replies get inline **bold** / *italic* / `code` via InlineMarkdown. Limits (daily, monthly AI budget) come back as codes and are shown as sentences.
 */
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { MentorLine, askMentor } from '../../services/personalCourseService';
import { CARD_CLASS } from '../dashboard/home/dashboardShared';
import { errorText, InlineMarkdown } from './shared';

// The "N messages left today" hint appears from this many remaining (the free trial allows 20 a day, a pass 80).
const NEAR_LIMIT = 5;

interface Props {
  lessonId: string;
  initial: MentorLine[];
  /** Not opened yet, finished or locked: the panel stays visible but cannot send. */
  disabled: boolean;
}

export default function MentorPanel({ lessonId, initial, disabled }: Props) {
  const { t } = useTranslation('personalCourses');
  const [lines, setLines] = useState<MentorLine[]>(initial);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Daily mentor messages still available, as the server counted them after the last answer (null = not known yet / not near the limit).
  const [messagesLeft, setMessagesLeft] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [lines.length, busy]);

  async function send(e: FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy || disabled) return;
    setBusy(true);
    setError(null);
    const now = new Date().toISOString();
    setLines((prev) => [...prev, { id: `u-${prev.length}`, role: 'user', text: message, createdAt: now }]);
    setText('');
    try {
      const { reply, messagesLeft: left } = await askMentor(lessonId, message);
      setLines((prev) => [...prev, { id: `m-${prev.length}`, role: 'mentor', text: reply, createdAt: new Date().toISOString() }]);
      setMessagesLeft(typeof left === 'number' && left <= NEAR_LIMIT ? left : null);
    } catch (err) {
      // Nothing was stored on the server: take the message back out and give it to the learner again.
      setLines((prev) => prev.slice(0, -1));
      setText(message);
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className={`${CARD_CLASS} flex flex-col p-4`} aria-labelledby="pc-mentor-title">
      <h2 id="pc-mentor-title" className="text-base font-extrabold text-cdc-ink">{t('mentor.title')}</h2>
      <p className="text-xs text-cdc-muted">{t('mentor.subtitle')}</p>

      <div className="mt-3 max-h-[26rem] min-h-[8rem] flex-1 space-y-2 overflow-y-auto" aria-live="polite">
        {lines.length === 0 && <p className="text-sm text-cdc-muted">{t('mentor.empty')}</p>}
        {lines.map((l) => (
          <div key={l.id} className={`rounded-xl px-3 py-2 text-sm ${l.role === 'user' ? 'ml-6 bg-cdc-primary-soft text-cdc-primary-ink' : 'mr-6 bg-cdc-bg text-cdc-ink'}`}>
            <p className="whitespace-pre-wrap break-words">{l.role === 'mentor' ? <InlineMarkdown text={l.text} /> : l.text}</p>
          </div>
        ))}
        {busy && <p className="text-xs text-cdc-muted">{t('mentor.thinking')}</p>}
        <div ref={endRef} />
      </div>

      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {messagesLeft !== null && !error && (
        <p role="status" className={`mt-2 text-xs font-semibold ${messagesLeft === 0 ? 'text-amber-700' : 'text-cdc-muted'}`} data-testid="pc-mentor-left">
          {messagesLeft === 0 ? t('mentor.lastMessage') : t('mentor.messagesLeft', { n: messagesLeft })}
        </p>
      )}
      <form onSubmit={send} className="mt-3 flex gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          disabled={disabled || busy}
          placeholder={t('mentor.placeholder')}
          aria-label={t('mentor.placeholder')}
          className="min-w-0 flex-1 rounded-xl border border-cdc-border bg-cdc-bg px-3 py-2 text-sm text-cdc-ink focus:outline-none focus:ring-2 focus:ring-cdc-primary disabled:opacity-60"
        />
        <button type="submit" disabled={disabled || busy || !text.trim()} className="vip-btn-primary cursor-pointer disabled:opacity-60">{t('mentor.send')}</button>
      </form>
    </aside>
  );
}
